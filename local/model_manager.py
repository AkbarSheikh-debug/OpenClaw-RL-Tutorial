"""
Single-GPU model owner: plain HF Transformers + bitsandbytes 4-bit + PEFT LoRA.

This deliberately avoids vLLM/SGLang/Unsloth's colocated-training APIs. Those
libraries can share GPU memory between a serving engine and a training graph,
which is how the H100 pipeline keeps serving while training runs — but their
colocated-training entry points change across releases and we can't verify
them without the target GPU (RTX 5080) in hand. Plain `model.generate()` +
`model.forward()` on the same PEFT model is slower (no continuous batching,
no paged attention) but the API surface is stable, so a single chat turn or a
training step reliably does what the code says.

Practical effect: only one of {generate, train_step} runs at a time (see the
lock below). For a single interactive user this is fine — you're not serving
concurrent traffic, you're chatting turn by turn.

Simplification vs. the H100 pipeline: the PRM judge reuses these same
weights (self-evaluation prompt) instead of a second dedicated model copy —
a second full copy of Qwen3-4B does not fit in 16GB alongside the policy and
the training graph.
"""

import os
import threading
from dataclasses import dataclass, field

import torch
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

MODEL_PATH = os.environ.get("LOCAL_MODEL_PATH", "./local/models/Qwen3-4B-Thinking-2507")
MAX_SEQ_LENGTH = int(os.environ.get("MAX_SEQ_LENGTH", "8192"))
MAX_RESPONSE_LENGTH = int(os.environ.get("MAX_RESPONSE_LENGTH", "1536"))
LORA_RANK = int(os.environ.get("LORA_RANK", "16"))

LR = float(os.environ.get("LOCAL_LR", "1e-6"))
KL_COEF = float(os.environ.get("LOCAL_KL_COEF", "0.02"))
CLIP_LOW = float(os.environ.get("LOCAL_CLIP_LOW", "0.2"))
CLIP_HIGH = float(os.environ.get("LOCAL_CLIP_HIGH", "0.28"))
MAX_GRAD_NORM = float(os.environ.get("LOCAL_MAX_GRAD_NORM", "1.0"))


@dataclass
class RolloutSample:
    """One buffered turn, ready for a GRPO-style update.

    rollout_logprobs are the log-probs of each response token *at generation
    time* (the behavior policy). By the time train_step runs, the policy may
    have drifted slightly from earlier steps in the same batch, so the loss
    uses importance-sampling ratios rather than assuming they're identical —
    same as slime's actor.
    """

    prompt_ids: list
    response_ids: list
    rollout_logprobs: list
    reward: float
    exclude: bool = False
    session_id: str = ""
    turn: int = 0


class ModelManager:
    def __init__(self):
        print(f"[model] loading {MODEL_PATH} in 4-bit (max_seq_len={MAX_SEQ_LENGTH})...")
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_PATH, trust_remote_code=True)
        if self.tokenizer.pad_token_id is None:
            self.tokenizer.pad_token = self.tokenizer.eos_token

        bnb_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=torch.bfloat16,
            bnb_4bit_use_double_quant=True,
        )
        base_model = AutoModelForCausalLM.from_pretrained(
            MODEL_PATH,
            quantization_config=bnb_config,
            device_map={"": 0},
            trust_remote_code=True,
        )
        base_model = prepare_model_for_kbit_training(base_model, use_gradient_checkpointing=True)

        lora_config = LoraConfig(
            r=LORA_RANK,
            lora_alpha=LORA_RANK * 2,
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                             "gate_proj", "up_proj", "down_proj"],
            lora_dropout=0.0,
            bias="none",
            task_type="CAUSAL_LM",
        )
        self.model = get_peft_model(base_model, lora_config)
        self.model.print_trainable_parameters()

        self.optimizer = torch.optim.AdamW(
            [p for p in self.model.parameters() if p.requires_grad], lr=LR
        )

        # Serializes GPU access: generation and training never run concurrently.
        self._lock = threading.Lock()
        self.step_count = 0

    # ------------------------------------------------------------ generation
    @torch.no_grad()
    def generate_raw(self, prompt_text: str, temperature: float = 0.6, max_tokens: int | None = None):
        """Generate a continuation of an already-chat-templated prompt string.

        Returns (text, prompt_token_ids, response_token_ids, response_logprobs).

        prompt_token_ids is returned (rather than left for the caller to
        re-tokenize) because it may have been left-truncated here to fit
        MAX_SEQ_LENGTH — the caller must use *this* value when buffering the
        sample for training, or the training-time forward pass would replay
        the response against a different (longer) prompt than the one it was
        actually generated from, breaking the whole point of storing
        rollout logprobs for importance sampling.

        response_logprobs are computed via a dedicated teacher-forced forward
        pass over the raw (untempered) logits — NOT read off
        `generate()`'s `output.scores`, which are already temperature/top-p
        processed. Using processed scores here would make the training-time
        ratio `exp(new_logprobs - old_logprobs)` compare two different
        distribution definitions (tempered vs. raw), so it wouldn't be ~1
        even on the very first step when the weights haven't moved at all.
        """
        # Hard-capped at MAX_RESPONSE_LENGTH regardless of what a caller asks
        # for: a large enough request would otherwise make the budget below
        # go negative and crush the prompt down to almost nothing.
        max_tokens = min(max_tokens, MAX_RESPONSE_LENGTH) if max_tokens else MAX_RESPONSE_LENGTH
        with self._lock:
            self.model.eval()
            input_ids = self.tokenizer(
                prompt_text, return_tensors="pt", add_special_tokens=False
            )["input_ids"].to(self.model.device)

            # Crude but effective: enforce the context budget by dropping the
            # oldest tokens. May occasionally cut a message mid-way for very
            # long histories; that's preferable to unbounded growth -> OOM.
            budget = max(MAX_SEQ_LENGTH - max_tokens, 1)
            if input_ids.shape[1] > budget:
                input_ids = input_ids[:, -budget:]
            prompt_len = input_ids.shape[1]

            output = self.model.generate(
                input_ids=input_ids,
                max_new_tokens=max_tokens,
                do_sample=temperature > 0,
                temperature=max(temperature, 1e-5),
                top_p=1.0,
                top_k=0,
                pad_token_id=self.tokenizer.pad_token_id,
            )
            response_ids = output[0][prompt_len:].tolist()
            text = self.tokenizer.decode(response_ids, skip_special_tokens=True)
            logprobs = self._teacher_forced_logprobs(input_ids, response_ids) if response_ids else []

        return text, input_ids[0].tolist(), response_ids, logprobs

    def _teacher_forced_logprobs(self, prompt_ids: torch.Tensor, response_ids: list) -> list:
        """Raw (untempered) log-prob of each response token under the current
        weights — used as the 'old' policy logprobs for train_step's
        importance-sampling ratio, computed the same way train_step computes
        'new'/'ref' logprobs so all three are directly comparable.
        """
        resp_ids_t = torch.tensor([response_ids], device=self.model.device)
        full_ids = torch.cat([prompt_ids, resp_ids_t], dim=1)
        resp_len = len(response_ids)
        target_ids = full_ids[:, 1:][:, -resp_len:]
        logits = self.model(full_ids).logits[:, :-1, :][:, -resp_len:, :]
        logprobs = torch.log_softmax(logits.float(), dim=-1) \
            .gather(-1, target_ids.unsqueeze(-1)).squeeze(-1).squeeze(0)
        return logprobs.tolist()

    # -------------------------------------------------------------- training
    def train_step(self, batch: list[RolloutSample]) -> dict:
        """One GRPO-style update (PPO-clip surrogate + low-variance KL) over LoRA weights.

        Mirrors the H100 pipeline's GRPO args: eps-clip 0.2 / eps-clip-high
        0.28, kl-loss-coef 0.02, kl-loss-type low_var_kl, and
        disable-rewards-normalization (group size is 1 here too — the raw PRM
        score in {-1, 0, 1} is used directly as the advantage).

        Each sample's loss.backward() is called individually (gradients
        accumulate via autograd) rather than stacking the batch into one
        forward pass, to keep peak activation memory to one sequence at a
        time on a 16GB card. Each loss is pre-divided by len(batch) so the
        accumulated gradient is a proper batch mean instead of a sum that
        scales with LOCAL_BATCH_SIZE — otherwise the effective step size
        would grow with batch size before grad-norm clipping ever kicks in.
        """
        with self._lock:
            self.model.train()
            self.optimizer.zero_grad()

            total_policy_loss, total_kl, n_samples = 0.0, 0.0, 0

            for sample in batch:
                if sample.exclude or not sample.response_ids:
                    continue

                full_ids = torch.tensor(
                    [sample.prompt_ids + sample.response_ids], device=self.model.device
                )
                resp_len = len(sample.response_ids)
                target_ids = full_ids[:, 1:][:, -resp_len:]

                logits = self.model(full_ids).logits[:, :-1, :]
                new_logprobs = torch.log_softmax(logits.float(), dim=-1)[:, -resp_len:, :] \
                    .gather(-1, target_ids.unsqueeze(-1)).squeeze(-1).squeeze(0)

                with torch.no_grad(), self.model.disable_adapter():
                    ref_logits = self.model(full_ids).logits[:, :-1, :]
                    ref_logprobs = torch.log_softmax(ref_logits.float(), dim=-1)[:, -resp_len:, :] \
                        .gather(-1, target_ids.unsqueeze(-1)).squeeze(-1).squeeze(0)

                old_logprobs = torch.tensor(
                    sample.rollout_logprobs, device=self.model.device, dtype=torch.float32
                )
                advantage = sample.reward

                ratio = torch.exp(new_logprobs - old_logprobs)
                clipped = torch.clamp(ratio, 1 - CLIP_LOW, 1 + CLIP_HIGH)
                policy_loss = -torch.min(ratio * advantage, clipped * advantage).mean()

                # low-variance (k3) KL estimator: exp(ref - new) - (ref - new) - 1
                delta = ref_logprobs - new_logprobs
                kl = (torch.exp(delta) - delta - 1).mean()

                loss = (policy_loss + KL_COEF * kl) / len(batch)
                loss.backward()

                total_policy_loss += float(policy_loss.item())
                total_kl += float(kl.item())
                n_samples += 1

            if n_samples:
                torch.nn.utils.clip_grad_norm_(
                    [p for p in self.model.parameters() if p.requires_grad], MAX_GRAD_NORM
                )
                self.optimizer.step()
            self.step_count += 1

        return {
            "step": self.step_count,
            "policy_loss": total_policy_loss / max(n_samples, 1),
            "kl": total_kl / max(n_samples, 1),
            "samples_trained": n_samples,
            "samples_total": len(batch),
        }

    def save_adapter(self, path: str):
        with self._lock:
            self.model.save_pretrained(path)
        print(f"[model] adapter checkpoint saved to {path}")

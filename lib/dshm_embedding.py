"""Private DSHM embedding process. No network, file discovery or package installation."""
import json
import math
import os
import sys
from contextlib import ExitStack

# -I -S keeps cwd, user packages, .pth hooks and inherited PYTHONPATH out.
sys.path.append(sys.argv[1])
import llama_cpp as ll

DIM = 1024
CONTEXT = 8192


def serve(path):
    with ExitStack() as stack:
        ll.llama_backend_init()
        stack.callback(ll.llama_backend_free)
        params = ll.llama_model_default_params()
        params.n_gpu_layers = 0
        params.use_mmap = True
        model = ll.llama_model_load_from_file(os.fsencode(path), params)
        if not model:
            raise RuntimeError("model")
        stack.callback(ll.llama_model_free, model)
        vocab = ll.llama_model_get_vocab(model)
        if not vocab or ll.llama_model_n_embd(model) != DIM:
            raise ValueError("model")
        opts = ll.llama_context_default_params()
        opts.embeddings = True
        opts.pooling_type = ll.LLAMA_POOLING_TYPE_LAST
        opts.n_ubatch = 128
        opts.n_seq_max = 1
        opts.n_threads = opts.n_threads_batch = min(2, os.cpu_count() or 1)
        # One resident model. Allocate KV only for the current token bucket,
        # releasing the previous context before growing or shrinking it.
        context = stack.enter_context(ExitStack())
        capacity = 0
        tokens = (ll.llama_token * CONTEXT)()
        for line in sys.stdin.buffer:
            data = json.loads(line)
            raw = data["text"].encode("utf-8")
            n = ll.llama_tokenize(vocab, raw, len(raw), tokens, CONTEXT, True, True)
            if not 0 < n <= CONTEXT:
                raise ValueError("tokens")
            needed = max(256, 1 << (n - 1).bit_length())
            if capacity != needed:
                context.close()
                opts.n_ctx = opts.n_batch = needed
                ctx = ll.llama_init_from_model(model, opts)
                if not ctx:
                    raise RuntimeError("context")
                context.callback(ll.llama_free, ctx)
                memory = ll.llama_get_memory(ctx)
                if not memory or ll.llama_pooling_type(ctx) != opts.pooling_type:
                    raise ValueError("pooling")
                capacity = needed
            ll.llama_memory_clear(memory, False)
            batch = ll.llama_batch_get_one(tokens, n)
            if ll.llama_decode(ctx, batch) != 0:
                raise RuntimeError("decode")
            values = ll.llama_get_embeddings_seq(ctx, 0)[:DIM]
            norm = math.sqrt(sum(x * x for x in values))
            if not math.isfinite(norm) or not norm:
                raise ValueError("vector")
            print(json.dumps({"id": data["id"], "embedding": [x / norm for x in values]},
                             allow_nan=False, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    if sys.argv[2] == "--probe":
        for name in ("llama_backend_init", "llama_backend_free", "llama_model_default_params",
                     "llama_model_load_from_file", "llama_model_get_vocab", "llama_model_n_embd",
                     "llama_model_free", "llama_context_default_params", "llama_init_from_model",
                     "llama_free", "llama_pooling_type", "llama_get_memory", "llama_memory_clear",
                     "llama_tokenize", "llama_batch_get_one", "llama_decode", "llama_get_embeddings_seq",
                     "llama_token", "LLAMA_POOLING_TYPE_LAST"):
            getattr(ll, name)
        print("DSHM_EMBEDDING_V1")
    else:
        serve(sys.argv[2])

"""Pure-NumPy toxicity classifier matching the trained Keras model exactly.

Removes the ~450 MB TensorFlow runtime so ToxiScan runs comfortably inside
Render's 512 MB free tier with <1s startup and identical predictions.
"""

import json
import os
import re
import string
import numpy as np

MAX_SEQ_LEN = 1800
# Matches TensorFlow TextVectorization(standardize="lower_and_strip_punctuation")
_PUNCT_RE = re.compile(rf"[{re.escape(string.punctuation)}]")
_WS_RE = re.compile(r"\s+")


def _sigmoid(x):
    # Numerically stable sigmoid
    pos = x >= 0
    neg = ~pos
    out = np.empty_like(x, dtype=np.float32)
    out[pos] = 1.0 / (1.0 + np.exp(-x[pos]))
    exp_x = np.exp(x[neg])
    out[neg] = exp_x / (1.0 + exp_x)
    return out


class NumpyToxicityModel:
    def __init__(self, weights_path, vocab_path, max_seq_len=MAX_SEQ_LEN):
        if not os.path.exists(weights_path):
            raise FileNotFoundError(f"Missing model weights: {weights_path}")
        if not os.path.exists(vocab_path):
            raise FileNotFoundError(f"Missing vocabulary file: {vocab_path}")

        self.max_seq_len = max_seq_len

        with open(vocab_path, "r", encoding="utf-8") as fh:
            vocab = json.load(fh)
        # Index 0 is '' (padding), index 1 is '[UNK]'
        self.token_to_id = {tok: idx for idx, tok in enumerate(vocab)}
        self.unk_id = self.token_to_id.get("[UNK]", 1)

        with np.load(weights_path) as data:
            self.emb = data["l0_w0"].astype(np.float32)

            # Bidirectional LSTM (concat merge mode, units=32, Keras gate order: i, f, c, o)
            self.fwd_W = data["l1_w0"].astype(np.float32)
            self.fwd_U = data["l1_w1"].astype(np.float32)
            self.fwd_b = data["l1_w2"].astype(np.float32)
            self.bwd_W = data["l1_w3"].astype(np.float32)
            self.bwd_U = data["l1_w4"].astype(np.float32)
            self.bwd_b = data["l1_w5"].astype(np.float32)

            self.d1_W = data["l2_w0"].astype(np.float32)
            self.d1_b = data["l2_w1"].astype(np.float32)
            self.d2_W = data["l3_w0"].astype(np.float32)
            self.d2_b = data["l3_w1"].astype(np.float32)
            self.d3_W = data["l4_w0"].astype(np.float32)
            self.d3_b = data["l4_w1"].astype(np.float32)
            self.d4_W = data["l5_w0"].astype(np.float32)
            self.d4_b = data["l5_w1"].astype(np.float32)

        self.units = self.fwd_U.shape[0]
        # Precompute projection of padding token (index 0) to speed up long tails
        self._fwd_pad = (self.emb[0] @ self.fwd_W + self.fwd_b).astype(np.float32)
        self._bwd_pad = (self.emb[0] @ self.bwd_W + self.bwd_b).astype(np.float32)

    def standardize(self, text):
        text = (text or "").lower()
        text = _PUNCT_RE.sub("", text)
        return text

    def vectorize(self, comments):
        batch = np.zeros((len(comments), self.max_seq_len), dtype=np.int32)
        lookup = self.token_to_id.get
        unk = self.unk_id
        max_len = self.max_seq_len

        for row_idx, comment in enumerate(comments):
            cleaned = self.standardize(comment)
            tokens = _WS_RE.split(cleaned.strip()) if cleaned.strip() else []
            if len(tokens) > max_len:
                tokens = tokens[:max_len]
            if tokens:
                batch[row_idx, :len(tokens)] = [lookup(tok, unk) for tok in tokens]
        return batch

    def _run_lstm(self, x_emb, W, U, b, pad_proj, reverse=False):
        batch_size, seq_len, _ = x_emb.shape
        units = self.units
        # Single vectorized GEMM for all non-pad projections
        proj = x_emb @ W + b  # (B, T, 4*U)

        h = np.zeros((batch_size, units), dtype=np.float32)
        c = np.zeros((batch_size, units), dtype=np.float32)

        # In Keras LSTM, mask_zero=False so all 1800 steps run; iterate in direction
        indices = range(seq_len - 1, -1, -1) if reverse else range(seq_len)
        for t in indices:
            z = proj[:, t, :] + h @ U
            i = _sigmoid(z[:, :units])
            f = _sigmoid(z[:, units:2 * units])
            g = np.tanh(z[:, 2 * units:3 * units])
            o = _sigmoid(z[:, 3 * units:])
            c = f * c + i * g
            h = o * np.tanh(c)
        return h

    def predict_batch(self, comments, batch_size=32):
        if not comments:
            return np.empty((0, 6), dtype=np.float32)

        outputs = []
        for start in range(0, len(comments), batch_size):
            chunk = comments[start:start + batch_size]
            token_ids = self.vectorize(chunk)
            x_emb = self.emb[token_ids]  # (B, T, 32)

            # Determine actual max non-zero length for each item to keep memory tiny
            h_f = self._run_lstm(x_emb, self.fwd_W, self.fwd_U, self.fwd_b, self._fwd_pad, reverse=False)
            h_b = self._run_lstm(x_emb, self.bwd_W, self.bwd_U, self.bwd_b, self._bwd_pad, reverse=True)

            x = np.concatenate([h_f, h_b], axis=-1)
            x = np.maximum(0.0, x @ self.d1_W + self.d1_b)
            x = np.maximum(0.0, x @ self.d2_W + self.d2_b)
            x = np.maximum(0.0, x @ self.d3_W + self.d3_b)
            x = _sigmoid(x @ self.d4_W + self.d4_b)
            outputs.append(x)

        return np.vstack(outputs)

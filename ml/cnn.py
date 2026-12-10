"""Small, genuinely trainable CNN. NumPy backpropagation; no pretrained weights.

32x32 grayscale -> 8 convolution filters 5x5/stride 2 -> ReLU ->
32-unit dense/ReLU -> softmax. Scores are NOT calibrated probabilities.
"""
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view


class CNN:
    def __init__(self, classes=3, seed=42):
        rng = np.random.default_rng(seed)
        self.w = (rng.normal(size=(8, 5, 5)) * np.sqrt(2 / 25)).astype('float32')
        self.b = np.zeros(8, dtype='float32')
        self.h = (rng.normal(size=(8 * 14 * 14, 32)) * np.sqrt(2 / (8 * 14 * 14))).astype('float32')
        self.hb = np.zeros(32, dtype='float32')
        self.o = (rng.normal(size=(32, classes)) * np.sqrt(2 / 32)).astype('float32')
        self.ob = np.zeros(classes, dtype='float32')

    def forward(self, x):
        patches = sliding_window_view(x, (5, 5), axis=(1, 2))[:, ::2, ::2]
        conv = np.einsum('nxyij,kij->nkxy', patches, self.w, optimize=True) + self.b[None, :, None, None]
        flat = np.maximum(conv, 0).reshape(len(x), -1)
        hidden = flat @ self.h + self.hb
        activation = np.maximum(hidden, 0)
        logits = activation @ self.o + self.ob
        exp = np.exp(logits - logits.max(axis=1, keepdims=True))
        probs = exp / exp.sum(axis=1, keepdims=True)
        return probs, (patches, conv, flat, hidden, activation)

    def gradients(self, x, y):
        p, (patches, conv, flat, hidden, activation) = self.forward(x)
        loss = -np.log(np.maximum(p[np.arange(len(y)), y], 1e-9)).mean()
        delta = p.copy()
        delta[np.arange(len(y)), y] -= 1
        delta /= len(y)
        do = activation.T @ delta
        dob = delta.sum(axis=0)
        dhidden = (delta @ self.o.T) * (hidden > 0)
        dh = flat.T @ dhidden
        dhb = dhidden.sum(axis=0)
        dconv = (dhidden @ self.h.T).reshape(conv.shape) * (conv > 0)
        dw = np.einsum('nkxy,nxyij->kij', dconv, patches, optimize=True)
        db = dconv.sum(axis=(0, 2, 3))
        return float(loss), dict(w=dw, b=db, h=dh, hb=dhb, o=do, ob=dob)

    def fit(self, x, y, validation, epochs=40):
        rng = np.random.default_rng(42)
        best_loss, best = float('inf'), None
        history = []
        for epoch in range(epochs):
            indices = rng.permutation(len(x))
            for start in range(0, len(indices), 16):
                ids = indices[start:start + 16]
                _, grads = self.gradients(x[ids], y[ids])
                for name, grad in grads.items():
                    setattr(self, name, getattr(self, name) - 0.02 * np.clip(grad, -5, 5))
            vx, vy = validation
            vp = self.predict_proba(vx)
            loss = float(-np.log(np.maximum(vp[np.arange(len(vy)), vy], 1e-9)).mean())
            history.append({'epoch': epoch + 1, 'validation_loss': loss})
            if loss < best_loss:
                best_loss = loss
                best = {k: getattr(self, k).copy() for k in ('w', 'b', 'h', 'hb', 'o', 'ob')}
        for k, value in best.items():
            setattr(self, k, value)
        return history

    def predict_proba(self, x):
        return self.forward(x)[0]

    def save(self, filename):
        np.savez_compressed(filename, **{k: getattr(self, k) for k in ('w', 'b', 'h', 'hb', 'o', 'ob')})

    @classmethod
    def load(cls, filename):
        model = cls()
        with np.load(filename, allow_pickle=False) as saved:
            for k in saved.files:
                setattr(model, k, saved[k])
        return model

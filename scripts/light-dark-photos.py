"""Dark mode: a soft studio light behind black products, so they don't vanish into the dark card.

Only the backdrop changes. How much of each pixel is product is worked out from the two copies we already have
(the same photo on its light backdrop and on the dark #161617 one), and the light is added to the rest.
The light fades out before the edge of the photo, so the photo still sits on the card without a border.

  python3 scripts/light-dark-photos.py ID [ID ...]     (needs numpy and opencv-python)

Run it once per photo: it rewrites img/phd/ID.webp. Then add the ID to PHD_LIT in index.html, so browsers
that kept the old copy load the new one. Look at the result before committing it.
"""
import os, sys
import cv2, numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "img")
CARD, LIGHT, SPREAD = 22, 40, .13   # the card's grey, how much light at most, how far it spreads


def pair(k):
    light = [f"{ROOT}/phw/{k}.webp", f"{ROOT}/ph/{k}.webp", f"{ROOT}/cx/{k[3:]}.webp"]
    return cv2.imread(f"{ROOT}/phd/{k}.webp"), cv2.imread(next(p for p in light if os.path.exists(p)))


def product(l, d):
    """0 = backdrop, 1 = product"""
    sure = (np.abs(d.astype(np.int16) - CARD).max(2) <= 5) & (l.min(2) > 120)
    w, z = sure.astype(np.float32), max(l.shape[:2]) * .015
    q = lambda x: cv2.resize(cv2.GaussianBlur(cv2.resize(x, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA), (0, 0), z), (l.shape[1], l.shape[0]))
    n = q(w) + 1e-4
    back = np.stack([(q(l[..., c] * w) + 1e-4 * 245) / n for c in range(3)], 2)
    a = 1 - np.clip(((l.astype(np.float32) - d) / np.maximum(back - CARD, 60)).mean(2), 0, 1)
    a[sure] = 0
    a[a < .06] = 0
    n, lab, _, _ = cv2.connectedComponentsWithStats((a > 0).astype(np.uint8), connectivity=8)   # writing wiped from the dark copy is backdrop
    most = np.zeros(n, int)
    np.maximum.at(most, lab.ravel(), np.abs(d.astype(np.int16) - CARD).max(2).ravel())
    return np.where(most[lab] <= 10, 0, a)


def lit(d, l):
    a = product(l, d)
    h, w = a.shape
    s = max(h, w)
    z = s * SPREAD / 4
    m = int(2.5 * z)
    smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))
    g = cv2.resize(a, (max(1, w // 4), max(1, h // 4)), interpolation=cv2.INTER_AREA)
    g = cv2.GaussianBlur(cv2.copyMakeBorder(g, m, m, m, m, cv2.BORDER_CONSTANT, value=0), (0, 0), z)[m:-m, m:-m]
    g = np.clip(cv2.resize(smooth(g / max(g.max(), 1e-6) * 1.25), (w, h), interpolation=cv2.INTER_CUBIC), 0, 1)
    edge = lambda n: smooth(np.minimum(np.arange(n), np.arange(n)[::-1]) / (s * .14))
    add = (1 - a) * g * np.outer(edge(h), edge(w)) * LIGHT
    add += (np.random.default_rng(1).random((h, w)) - .5) * (add > .5)   # a grain too fine to see, so the light has no steps
    return np.clip(d.astype(np.float32) + add[..., None] * np.array([1.05, 1, 1]), 0, 255).round().astype(np.uint8), a


if __name__ == "__main__":
    for k in sys.argv[1:]:
        d, l = pair(k)
        cv2.imwrite(f"{ROOT}/phd/{k}.webp", lit(d, l)[0], [cv2.IMWRITE_WEBP_QUALITY, 88])

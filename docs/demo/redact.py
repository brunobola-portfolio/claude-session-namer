import sys, os
from PIL import Image, ImageDraw
src, dst = sys.argv[1], sys.argv[2]
log = []
for name in sorted(os.listdir(src)):
    im = Image.open(os.path.join(src, name)).convert('RGB')
    W, H = im.size
    px = im.load()
    bg = px[5, 5]
    d = ImageDraw.Draw(im)
    # referral promo and "more notices" lines under the header
    d.rectangle([20, 138, W - 20, 186], fill=bg)
    # plan name in the header (" · Claude Max")
    d.rectangle([266, 74, 430, 97], fill=bg)
    # rotating notice slot: the text line right above the first horizontal rule below the header
    rule = None
    for y in range(200, H):
        lit = sum(1 for x in range(30, 780, 3) if sum(px[x, y]) > 360)
        if lit > 0.9 * len(range(30, 780, 3)):
            rule = y
            break
    if rule:
        d.rectangle([260, rule - 30, W - 20, rule - 9], fill=bg)
    log.append((name, rule))
    im.save(os.path.join(dst, name))
print(log[0], log[len(log)//2], log[-1], sum(1 for _, r in log if r is None), 'without rule')

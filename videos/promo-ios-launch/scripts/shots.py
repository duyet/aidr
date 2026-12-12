# Stage the film's screenshots as lossless WebP in assets/shots/.
#   python3 -I scripts/shots.py <appstore-screenshots/6.9 dir> <ios ui-test screenshots dir> assets/shots
# Sources: the App Store fixture set (ios-screenshots workflow, neutral sample stories) and the two
# "caught up" screens from the iOS UI tests (no publisher content on them).
import sys, os
from PIL import Image, ImageChops
src, ci, out = sys.argv[1:4]
names=['01-feed','02-today','03-story','04-share','05-weeks','06-calendar']
for lang in ['en','vi']:
    for n in names:
        Image.open(f'{src}/{lang}-{n}.png').convert('RGB').save(f'{out}/{lang}-{n}.webp', lossless=True, method=4)
    im=Image.open(f'{ci}/brief-end-{lang}.png').convert('RGB').resize((1320,2868), Image.LANCZOS)
    # The UI test ran at 2:46 with no signal bars; give it the fixture set's 9:41 status bar (same white ground).
    im.paste(Image.open(f'{src}/{lang}-02-today.png').convert('RGB').crop((0,0,1320,150)),(0,0))
    im.save(f'{out}/{lang}-09-caughtup.webp', lossless=True, method=4)
# S1 stream: the Today list rows, tiled, vertical motion blur baked in
for lang in ['en','vi']:
    t=Image.open(f'{src}/{lang}-02-today.png').convert('RGB').crop((0,590,1320,2620))
    t=t.resize((660,1015), Image.LANCZOS)
    strip=Image.new('RGB',(660,1015*3))
    for i in range(3): strip.paste(t,(0,1015*i))
    # vertical box blur: average of shifted copies
    acc=strip.copy(); n=1
    for d in range(-15,16):
        if d==0: continue
        acc=Image.blend(acc, ImageChops.offset(strip,0,d), 1/(n+1)); n+=1
    acc.save(f'{out}/{lang}-stream.webp', quality=82)
print(os.popen(f'du -sh {out}').read())

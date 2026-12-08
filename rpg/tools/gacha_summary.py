import json, os, sys
R = json.load(open(os.path.join(sys.argv[1], 'result.json'), encoding='utf-8'))
print(R['ok'], [k for k, v in R['checks'].items() if not (v if isinstance(v, bool) else v['ok'])], len(R['checks']))
print(sorted(set(c[:70] for c in R['console'])))
for k, v in R['timing'].items():
    if isinstance(v, dict) and 'ready' in v: print(k, 'ready', v['ready'], 'open->tier', v['tier_text_after_open'], 'fake', v['fake'])
    elif 'again' in k or 'fakeout' in k: print(k, v)

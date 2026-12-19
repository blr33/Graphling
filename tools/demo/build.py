import json,subprocess,sys
fr=json.load(open('/tmp/demo/rec/frames.json'))
with open('/tmp/demo/list.txt','w') as f:
    for i,x in enumerate(fr):
        d = (fr[i+1]['t']-x['t']) if i+1<len(fr) else 0.5
        f.write(f"file '/tmp/demo/rec/{x['name']}'\nduration {d:.4f}\n")
    f.write(f"file '/tmp/demo/rec/{fr[-1]['name']}'\n")
print(fr[-1]['t']-fr[0]['t'])

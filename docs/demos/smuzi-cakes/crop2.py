from PIL import Image, ImageStat
U='/root/.claude/uploads/2c7d3b20-e3e8-5f1f-b594-66bd17d1444a/'
S=1206/920
C={
'bento2':('7981032a',35,348,448,642),
'bento5':('7981032a',438,782,880,1232),
'cup6':('7981032a',33,1372,448,1660),
'p_straw':('f3cdd5d6',348,335,580,615),
'p_banana':('f3cdd5d6',348,862,580,1142),
'p_rasp':('f3cdd5d6',346,1396,572,1668),
'tr_big':('d72ee6f4',78,272,478,700),
'tr_velvet':('abf1b42c',42,282,312,652),
'tr_napoleon':('abf1b42c',640,780,915,1150),
'tr_honey':('abf1b42c',36,1305,318,1712),
}
sheet=Image.new('RGB',(5*240,2*240),'white')
for i,(n,(f,x0,y0,x1,y1)) in enumerate(C.items()):
    im=Image.open(U+f+'-image.png').convert('RGB')
    c=im.crop(tuple(int(v*S) for v in (x0,y0,x1,y1)))
    w,h=c.size; side=max(w,h)
    edge=Image.new('RGB',(2,h)); edge.paste(c.crop((0,0,1,h)),(0,0)); edge.paste(c.crop((w-1,0,w,h)),(1,0))
    bg=tuple(int(v) for v in ImageStat.Stat(edge).median)
    sq=Image.new('RGB',(side,side),bg); sq.paste(c,((side-w)//2,(side-h)//2))
    sq=sq.resize((800,800),Image.LANCZOS); sq.save(n+'.jpg',quality=88)
    sheet.paste(sq.resize((240,240)),((i%5)*240,(i//5)*240))
sheet.save('sheet.jpg')

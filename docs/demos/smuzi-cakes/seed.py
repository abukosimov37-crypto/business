import httpx, sys
B='http://localhost:8000/api'
c=httpx.Client(timeout=30)
tok=c.post(B+'/auth/login',json={'login':'owner','password':'localtest123'}).json()['access_token']
H={'Authorization':'Bearer '+tok}
P=[
 ('Бокс «Бенто + 2 капкейка»','Бенто-боксы','men','bento2',[('бокс',180)],True,'Бенто-торт стандарт 500 г и 2 капкейка с клубникой. Надпись на торте — по вашему желанию.'),
 ('Бокс «Бенто + 5 капкейков»','Бенто-боксы','men','bento5',[('бокс',220)],True,'Бенто-торт стандарт 500 г и 5 капкейков с клубникой. Отличный подарок на день рождения.'),
 ('Бокс «6 капкейков»','Капкейки','men','cup6',[('6 шт',120)],False,'6 капкейков с нежным кремом и свежей клубникой.'),
 ('Блинный тортик «Клубника»','Блинные тортики','kids','p_straw',[('350 г',59)],True,'Тонкие блинчики, нежный крем и свежая клубника.'),
 ('Блинный тортик «Банан»','Блинные тортики','kids','p_banana',[('350 г',57)],False,'Тонкие блинчики, нежный крем и банан.'),
 ('Блинный тортик «Малина»','Блинные тортики','kids','p_rasp',[('350 г',55)],False,'Тонкие блинчики, нежный крем и малина.'),
 ('Трайфл «Клубника банан»','Трайфлы','women','tr_big',[('300 г',75),('500 г',105)],True,'Шоколадный бисквит, начинка «клубника-банан», крем-чиз, шоколадный соус.'),
 ('Трайфл «Красный бархат»','Трайфлы','women','tr_velvet',[('200 г',40)],False,'Бисквит, крем-чиз, клубника, малиновое конфи.'),
 ('Трайфл «Наполеон»','Трайфлы','women','tr_napoleon',[('200 г',40)],False,'Слоёное тесто, крем-чиз, фирменный соус.'),
 ('Трайфл «Медовый»','Трайфлы','women','tr_honey',[('200 г',40)],False,'Медовое тесто, крем-чиз.'),
]
for name,cat,aud,img,vs,feat,desc in P:
    r=c.post(B+'/products',headers=H,json={'name':name,'category':cat,'audience':aud,'featured':feat,'description':desc,
        'variants':[{'size':s,'price_minor':p*100,'stock':99} for s,p in vs]})
    r.raise_for_status(); pid=r.json()['id']
    with open(img+'.jpg','rb') as f:
        c.post(f'{B}/products/{pid}/photos',headers=H,files={'file':(img+'.jpg',f,'image/jpeg')}).raise_for_status()
    print(pid,name)

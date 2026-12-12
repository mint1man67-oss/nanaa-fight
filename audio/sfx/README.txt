أصوات اللعبة
=============

١) مؤثرات الضربات (تتحط هنا)
   حط الملف بصيغة mp3 أو ogg أو wav في نفس المجلد ده، و سمّيه بنفس الاسم:
     punch1.mp3  punch2.mp3  punch3.mp3
     special1.mp3 special2.mp3 ultimate.mp3
     hit.mp3 block.mp3 ko.mp3 jump.mp3 land.mp3 dash.mp3 cat.mp3
     select.mp3 confirm.mp3 ui.mp3 round.mp3 win.mp3

   و بعدين افتح index.json و اكتب الاسم قصاد الملف، مثلاً:
     { "punch1": "audio/sfx/punch1.mp3",
       "hit":    "audio/sfx/hit.mp3" }

   خلاص. مش محتاج تلمس الكود: اللعبة بتقرا index.json و بتشغل الملف،
   و أي اسم مش مسجّل بتشغله بصوت مصنوع في الكود مؤقتاً.

   كل النداءات في الكود بتم عن طريق دالة واحدة:  SFX.play('punch1')

٢) الموسيقى
   audio/music/menu.mp3    موسيقى القائمة و اختيار الشخصية
   audio/music/fight.mp3   موسيقى القتال
   عايز تغيّرها؟ حط ملف بنفس الاسم و خلاص.

الرخص
  menu.mp3   = "Determined Pursuit" — Emma_MA — OpenGameArt — CC0
  fight.mp3  = "Fast fight / battle music (looped)" — XCVG — OpenGameArt — CC0

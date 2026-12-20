import type { Lang } from './routes';

// Public site copy. Every claim here is checked against the studio's actual behaviour
// (see PROGRESS.md "site claims"): no invented numbers, reviews or partners.

const ar = {
  brand: 'ردّة',
  brandLatin: 'Radda',
  skip: 'تخطَّ إلى المحتوى',
  nav: { home: 'الرئيسية', features: 'المزايا', how: 'كيف يعمل', templates: 'القوالب', community: 'المجتمع', faq: 'أسئلة', start: 'ابدأ الإنشاء', menu: 'القائمة', close: 'إغلاق القائمة' },
  communityShell: { title: 'مجتمع ردّة', lead: 'ملصقات بصوت نشرها ناس باسم «مجهول». اسمع، استخدم، أو عدّل على نسخة منها.', admin: 'إدارة المجتمع' },
  langName: 'English',
  langLabel: 'اللغة',
  themeDark: 'المظهر الداكن',
  themeLight: 'المظهر الفاتح',

  meta: {
    home: {
      title: 'ردّة — صانع ملصقات واتساب بالصوت، مجاني',
      description: 'اصنع ملصقات واتساب بصوت من صورك وفيديوهاتك وملفات GIF وتسجيلاتك الصوتية. مجاني بالكامل، بلا حساب ولا علامة مائية، وتتم المعالجة على جهازك.',
    },
    templates: { title: 'قوالب ملصقات بصوت جاهزة للتعديل — ردّة', description: 'قوالب أصلية لملصقات واتساب بالصوت: مضحك، ردود، ألعاب، ميمز عربية، حيوانات واحتفالات. استمع ثم عدّلها في الاستوديو مجاناً.' },
    guide: { title: 'طريقة صنع ملصق واتساب بصوت — دليل ردّة', description: 'خطوات تحويل فيديو أو صورة إلى ملصق واتساب بصوت على آيفون وأندرويد، وماذا تفعل إذا لم يظهر زر الصوت.' },
    privacy: { title: 'سياسة الخصوصية — ردّة', description: 'ملفاتك تُعالج على جهازك. ما نرفع أي ملصق إلا لما تختار نشره في مجتمع ردّة وتؤكد النشر. لا تتبع ولا إعلانات ولا حساب مطلوب.' },
    terms: { title: 'شروط الاستخدام — ردّة', description: 'شروط استخدام ردّة، الأداة المجانية لصنع ملصقات واتساب بالصوت.' },
    about: { title: 'عن ردّة', description: 'ردّة أداة مستقلة ومجانية لصنع ملصقات بصوت، مبنية بتقنيات الويب المفتوحة وتعمل على جهازك.' },
    community: { title: 'مجتمع ردّة — ملصقات واتساب بصوت من الناس', description: 'ملصقات بصوت نشرها الناس باسم «مجهول»: اسمعها، نزّلها، أو عدّل على نسخة منها في استوديو ردّة. مجاني وبلا حساب.' },
    post: { title: 'ملصق بصوت من «مجهول» — مجتمع ردّة', description: 'ملصق واتساب بصوت نُشر في مجتمع ردّة باسم «مجهول». اسمعه، استخدمه أو عدّل على نسخة منه.' },
    admin: { title: 'إدارة مجتمع ردّة', description: 'صفحة المشرفين.' },
    notfound: { title: 'الصفحة غير موجودة — ردّة', description: 'لم نجد هذه الصفحة.' },
  },

  hero: {
    title: 'خلّي ملصقاتك تحكي.',
    rotating: ['ملصقات بصوتك', 'ملصقات بتعبّر عنك', 'حوّل ضحكتك لملصق', 'خلّي ردّتك مسموعة'],
    sub: 'حوّل صورك وفيديوهاتك إلى ملصقات واتساب مع صوتك المفضل، مجانًا وبكل سهولة.',
    cta: 'اصنع ملصقك مجانًا',
    example: 'جرّب مثالًا',
    facts: ['مجاني بالكامل', 'بلا حساب', 'بلا علامة مائية'],
    tapHint: 'اضغط أي ملصق لتسمعه',
    chatName: 'شلة الويكند',
    chatStatus: 'متصل الآن',
    chatMsg1: 'وصلت؟',
    chatMsg2: 'دقيقة وأجيك 😅',
    play: 'تشغيل صوت الملصق',
  },

  showcase: {
    kicker: 'داخل الاستوديو',
    title: 'كل خطوة واضحة، من أول ملف إلى آخر تصدير',
    sub: 'هذه لقطات حقيقية من محرر ردّة، لا تصاميم تخيّلية.',
    steps: [
      { id: 'video', label: 'استيراد فيديو', text: 'افتح صورة أو فيديو أو GIF، ثم قصّ الجزء الذي تريده من الشريط الزمني.' },
      { id: 'audio', label: 'اختيار الصوت', text: 'استخدم صوت المقطع، أو سجّل صوتك، أو أضف ملفاً أو مؤثراً، وحرّكه على الشريط.' },
      { id: 'text', label: 'كتابة النص', text: 'خطوط عربية وإنجليزية، ألوان وحدود وظلال، وحركات ظهور واختفاء لكل نص.' },
      { id: 'background', label: 'إزالة الخلفية', text: 'إزالة تلقائية لخلفية الصور على جهازك، مع ممحاة وفرشاة استعادة للتفاصيل.' },
      { id: 'preview', label: 'معاينة المحادثة', text: 'شاهد الملصق داخل فقاعة محادثة قبل أن تصدّره.' },
      { id: 'export', label: 'التصدير', text: 'ملف جاهز لواتساب مع معاينة للملف النهائي نفسه، وتنزيل أو مشاركة مباشرة.' },
    ],
    play: 'تشغيل العرض',
    pause: 'إيقاف العرض',
    alt: 'لقطة من استوديو ردّة: ',
  },

  features: {
    kicker: 'المزايا',
    title: 'كل ما يحتاجه ملصق يُضحك ويُسمَع',
    items: {
      sound: { title: 'ملصقات بصوت', text: 'صوت يُسمع عند الضغط على الملصق في واتساب، بالمدة والتوقيت الذي تختاره.' },
      video: { title: 'فيديو وGIF إلى ملصق', text: 'اقتطع أفضل ثلاث ثوانٍ من أي مقطع أو صورة متحركة.' },
      voice: { title: 'سجّل صوتك', text: 'سجّل من الميكروفون مباشرة وقصّ التسجيل في مكانه.' },
      bg: { title: 'إزالة الخلفية', text: 'تلقائياً للصور، ويدوياً بالممحاة لأي تفصيل.' },
      text: { title: 'نص متحرك', text: 'ظهور بارتداد أو انزلاق أو تكبير، واهتزاز ونبض مستمر.' },
      mix: { title: 'تحرير الصوت ومزجه', text: 'طبقات صوت، تغيير الطبقة والسرعة، تنقية الضجيج ومؤثرات صوتية.' },
      reactions: { title: 'ردود جاهزة', text: 'قوالب أصلية تبدأ منها وتعدّل كل نص وصوت فيها.' },
      local: { title: 'على جهازك', text: 'التعديل على جهازك. ما بنرفع أي ملصق إلا لما تختار نشره في المجتمع وتؤكد النشر.' },
      free: { title: 'مجاني بلا حدود', text: 'اصنع ما تشاء من الملصقات، بلا اشتراك ولا علامة مائية.' },
    },
  },

  how: {
    kicker: 'كيف يعمل',
    title: 'أربع خطوات من جوالك إلى المحادثة',
    steps: [
      { title: 'ارفع صورة أو فيديو', text: 'من المعرض أو الملفات أو بالسحب والإفلات على الكمبيوتر.' },
      { title: 'خصّص الملصق والصوت', text: 'قصّ، اكتب، أزل الخلفية، واختر الصوت الذي يُسمع.' },
      { title: 'صدّر ملفك', text: 'ملف MP4 مربع بصوت، جاهز للحفظ أو المشاركة.' },
      { title: 'أكمل في واتساب', text: 'الملصقات ← إنشاء ← اختر المقطع ← الصوت الأصلي ← إرسال.' },
    ],
    note: 'الخطوة الأخيرة تتم داخل واتساب نفسه؛ لا يستطيع أي موقع إضافة الملصق نيابة عنك.',
  },

  playground: {
    kicker: 'جرّب واسمع',
    title: 'ملصقات بصوت، جاهزة لتعدّلها',
    sub: 'اضغط لتسمع. كل مثال قالب حقيقي يفتح في الاستوديو بنصوصه وأصواته.',
    all: 'الكل',
    categories: { funny: 'مضحك', reactions: 'ردود', gaming: 'ألعاب', memes: 'ميمز عربي', animals: 'حيوانات', celebration: 'احتفالات' },
    play: 'تشغيل',
    pause: 'إيقاف',
    customize: 'عدّله',
    customizeLabel: 'عدّل هذا القالب في الاستوديو: ',
  },

  free: {
    kicker: 'مجاني للأبد',
    title: 'لا خطة مدفوعة. لا مفاجآت.',
    text: 'ردّة مجاني بالكامل. لا يوجد إصدار "احترافي" مخفي خلف الأزرار.',
    points: ['لا خطة مميزة', 'لا اشتراكات', 'لا رسوم مخفية', 'لا علامة مائية', 'لا تسجيل إلزامي'],
  },

  privacy: {
    kicker: 'الخصوصية',
    title: 'ملفاتك تبقى عندك',
    text: 'كل المعالجة، من قص الفيديو إلى إزالة الخلفية والترميز، تتم داخل متصفحك. ما بنرفع أي ملصق إلا لما تختار نشره في المجتمع وتؤكد النشر، وحتى وقتها نرفع الملصق النهائي فقط، لا ملفاتك الأصلية.',
    points: [
      { title: 'معالجة محلية', text: 'محرّك الفيديو ونموذج إزالة الخلفية يعملان على جهازك.' },
      { title: 'بلا تتبّع', text: 'لا أدوات تحليلات، لا إعلانات، لا ملفات تعريف لجهات خارجية.' },
      { title: 'مشاريعك محفوظة محلياً', text: 'تُحفظ في متصفحك، ويمكنك أخذ نسخة احتياطية أو حذفها متى شئت.' },
    ],
    more: 'اقرأ سياسة الخصوصية',
  },

  faq: {
    kicker: 'أسئلة شائعة',
    title: 'إجابات قبل أن تسأل',
    items: [
      {
        q: 'كيف أصنع ملصق واتساب بصوت؟',
        a: 'افتح الاستوديو واختر صورة أو فيديو، أضف الصوت والنص، ثم اضغط "جهّز لواتساب" لتصدير مقطع MP4. في واتساب افتح الملصقات ← إنشاء، اختر المقطع، ثم اختر "الصوت الأصلي".',
      },
      {
        q: 'هل يستطيع ردّة إضافة الملصق إلى واتساب مباشرة؟',
        a: 'لا. واتساب لا يوفّر طريقة رسمية لأي موقع ويب لإضافة ملصق أو حزمة ملصقات. ردّة يجهّز الملف بالمواصفات المناسبة، وتكمل أنت الإنشاء داخل واتساب. المشاركة إلى واتساب ترسل الملف كفيديو، وليست تثبيتاً لملصق.',
      },
      {
        q: 'هل يعمل على آيفون وأندرويد؟',
        a: 'نعم، يعمل في Safari على آيفون وفي Chrome على أندرويد وعلى متصفحات الكمبيوتر الحديثة. ميزة صوت الملصقات داخل واتساب حديثة، وقد تحتاج تحديث التطبيق.',
      },
      {
        q: 'ما الملفات التي يمكنني استخدامها؟',
        a: 'الصور: PNG وJPG وWebP وGIF وHEIC. الفيديو: MP4 وMOV وWebM. الصوت: MP3 وWAV وM4A وAAC وOGG وOpus، أو صوت من فيديو، أو تسجيل من الميكروفون.',
      },
      {
        q: 'هل تُرفع ملفاتي إلى خادم؟',
        a: 'لا. كل المعالجة تتم في متصفحك. يُنزَّل محرّك الفيديو ونموذج إزالة الخلفية من موقع ردّة نفسه عند الحاجة، ثم يعملان على جهازك. الاستثناء الوحيد: إذا اخترت «عام» ونشرت ملصقًا في مجتمع ردّة وأكدت النشر، نرفع الملصق النهائي ومعاينته فقط.',
      },
      {
        q: 'وش هو مجتمع ردّة؟',
        a: 'مكان اختياري تنشر فيه ملصقاتك باسم «مجهول» ليسمعها غيرك ويحمّلها ويعدّل على نسخة منها. التصفح بدون تسجيل. ملصقاتك خاصة إلا إذا اخترت نشرها. «مجهول» يعني إننا ما نعرض أي اسم، لكن محتوى الملصق نفسه قد يعرّف بك، فانتبه للوجوه والأصوات والأسماء.',
      },
      {
        q: 'أين تُحفظ ملصقاتي ومشاريعي؟',
        a: 'الملفات المصدّرة تُحفظ في التنزيلات أو الصور حسب اختيارك. المشاريع تُحفظ في متصفحك على هذا الجهاز، ويمكنك أخذ نسخة احتياطية منها من "مشاريعي". مسح بيانات الموقع يحذفها.',
      },
      {
        q: 'هل هو مجاني فعلاً؟',
        a: 'نعم. بلا اشتراك، بلا علامة مائية، بلا حساب، وبلا حد لعدد الملصقات.',
      },
      {
        q: 'لا يظهر عندي زر الصوت في واتساب، ماذا أفعل؟',
        a: 'حدّث واتساب أولاً؛ الميزة حديثة وقد تصل تدريجياً حسب الجهاز والدولة. تأكد أنك اخترت المقطع من الملصقات ← إنشاء وليس من زر المرفقات، وأن المقطع فيه صوت مسموع.',
      },
    ],
  },

  finale: { title: 'ملصقك الأول على بعد دقيقة.', text: 'افتح الاستوديو، اختر صورة أو فيديو، وخلّ الملصق يتكلم.', cta: 'اصنع ملصقك مجانًا' },

  footer: {
    tagline: 'ملصقات واتساب بصوتك. مجاناً، وعلى جهازك.',
    product: 'المنتج',
    studio: 'الاستوديو',
    projects: 'مشاريعي',
    help: 'المساعدة',
    legal: 'قانوني',
    independent: 'ردّة منتج مستقل وغير تابع لواتساب أو Meta ولا مُعتمَد منهما. واتساب علامة تجارية لشركة WhatsApp LLC.',
    made: 'صُنع بتقنيات الويب المفتوحة.',
  },

  templatesPage: {
    title: 'قوالب ملصقات بصوت',
    sub: 'رسومات وأصوات أصلية صنعناها لردّة. استمع، ثم افتح أي قالب في الاستوديو وغيّر كل شيء فيه.',
  },

  guidePage: {
    title: 'دليل صنع ملصق واتساب بصوت',
    sub: 'من الملف إلى المحادثة، خطوة بخطوة.',
    studioTitle: 'في ردّة',
    studioSteps: [
      'افتح الاستوديو واختر صورة أو فيديو أو GIF، أو ابدأ من قالب.',
      'قصّ المقطع حتى 10 ثوانٍ (المثالي 3 ثوانٍ)، وأضف النصوص والعناصر.',
      'من تبويب الصوت: صوت المقطع، أو ملف صوتي، أو تسجيل، أو مؤثر.',
      'اضغط "جهّز لواتساب"، ثم نزّل الملف أو شاركه.',
    ],
    whatsappTitle: 'في واتساب',
    install: {
      title: 'ثبّت ردّة على جهازك',
      lead: 'يمكنك إضافة ردّة إلى الشاشة الرئيسية ليفتح في نافذته الخاصة كتطبيق. التثبيت اختياري ومجاني.',
      button: 'تثبيت ردّة',
      installed: 'ردّة مثبّت على هذا الجهاز.',
      ios: ['افتح ردّة في Safari.', 'اضغط زر المشاركة.', 'اختر "إضافة إلى الشاشة الرئيسية" ثم "إضافة".'],
      android: ['افتح ردّة في Chrome.', 'اضغط زر "تثبيت ردّة" هنا إن ظهر، أو افتح قائمة ⋮ ثم "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".'],
      desktop: 'على الكمبيوتر: في Chrome أو Edge اضغط أيقونة التثبيت في شريط العنوان.',
      offline: 'بعد فتح الاستوديو مرة واحدة يعمل التحرير والتصدير الأساسي دون إنترنت. إزالة الخلفية والتحويل عبر FFmpeg يحتاجان الإنترنت أول مرة لأنهما لا يُنزَّلان مسبقًا.',
      note: 'التطبيق المثبّت هو نفس الموقع في نافذة مستقلة: لا يحصل على أي صلاحيات خاصة في واتساب، ولا يستطيع إضافة الملصقات إليه نيابة عنك.',
    },
    formatsTitle: 'الصيغ التي يصدّرها ردّة',
    formats: [
      ['MP4 مربع بصوت', 'الطريقة الأساسية: تختاره في واتساب من الملصقات ← إنشاء.'],
      ['صورة PNG + صوت M4A', 'إن كانت نسختك من واتساب تسمح باستيراد ملف صوتي للملصق.'],
      ['PNG وWebP', 'صور ملصقات شفافة، ثابتة أو متحركة.'],
      ['صوت فقط', 'M4A أو Opus أو WAV.'],
      ['ملفات حزمة', 'WebP بحجم 512 وأيقونة 96 وصوت Opus، لمطوري تطبيقات حزم الملصقات.'],
    ],
    tryCta: 'افتح الاستوديو',
  },

  privacyPage: {
    title: 'سياسة الخصوصية',
    updated: 'آخر تحديث: 20 ديسمبر 2026',
    sections: [
      ['باختصار', 'الصور والفيديوهات والأصوات التي تفتحها تُعالج داخل متصفحك. ما نرفع أي ملصق إلا لما تختار نشره في مجتمع ردّة وتؤكد النشر. فتح نموذج النشر أو اختيار «عام» أو الحفظ أو التصدير أو المشاركة أو الإلغاء لا يرفع شيئًا.'],
      ['ما يحدث لملفاتك', 'عند فتح ملف، يقرؤه متصفحك من جهازك مباشرة. القص والكتابة وإزالة الخلفية واستخراج الصوت والترميز تتم كلها على جهازك. لا نملك أي نسخة منها إلا الملصق النهائي الذي تختار نشره.'],
      ['ما يُحفظ على جهازك', 'المشاريع المحفوظة والمسودة الحالية تُحفظ في قاعدة بيانات المتصفح (IndexedDB) على هذا الجهاز، ومعها نسخة من آخر ملف صدّرته (حتى 7 أيام أو حتى التصدير التالي) لتجده إن عدت من واتساب. تفضيلات مثل اللغة والمظهر تُحفظ في التخزين المحلي. يمكنك حذف كل ذلك من الإعدادات أو بمسح بيانات الموقع.'],
      ['الملفات التي يُنزّلها الموقع', 'عند الحاجة، يُنزّل المتصفح محرّك الفيديو (FFmpeg) ونموذج إزالة الخلفية من موقع ردّة نفسه، وقد يحتفظ بهما للاستخدام القادم. الخطوط مستضافة على الموقع نفسه أيضاً.'],
      ['مجتمع ردّة (اختياري)', 'إذا نشرت ملصقًا نرفع فقط: ملف الملصق النهائي (MP4 مربع كما صدّرته)، وصورة معاينة صغيرة منه، والعنوان والتصنيف والوسوم التي كتبتها، واختياريًا نسخة من الملصق بدون النص مع النص كقيم قابلة للتعديل إذا فعّلت ذلك. لا نرفع ملفاتك الأصلية، ولا الأجزاء المقصوصة أو المحذوفة، ولا الطبقات المخفية، ولا المشروع أو سجل التعديل أو أسماء الملفات. نفحص الملف المرفوع على الخادم ونرفض ما فيه بيانات موقع.'],
      ['هوية الزائر', 'للإعجاب أو النشر ننشئ ملف تعريف ارتباط ضروري (radda_guest) يربط منشوراتك بهذا المتصفح، ونحفظ منه بصمة مشفّرة فقط. لا اسم ولا بريد ولا رقم. مسح بيانات الموقع يفقدك إدارة منشوراتك، إلا إذا احتفظت برمز الاسترجاع (نحفظ منه بصمة لا يمكن عكسها).'],
      ['المنشور «مجهول» وليس مجهولًا تمامًا', 'لا نعرض أي اسم، لكن محتوى الملصق قد يعرّف بك، والملصقات العامة يمكن لأي شخص تحميلها. النسخ التي حفظها غيرك لا يمكن سحبها حتى لو حذفت المنشور.'],
      ['الحد من الإساءة', 'لمنع الإغراق نحسب بصمة يومية مشفّرة من عنوان IP مع ملح سري يتغيّر يوميًا، ونستخدمها لحدود النشر والإعجاب. لا نحفظ عنوان IP نفسه في قاعدة البيانات.'],
      ['البلاغات والإشراف', 'البلاغات سرية ولا يراها إلا المشرفون. يمكن للمشرفين إخفاء أو إزالة أي منشور، وكل إجراء يُسجَّل. عند الإزالة أو الحذف نحذف الملفات من التخزين فورًا، لكن نسخًا مؤقتة قد تبقى في ذاكرة المتصفحات أو الشبكة لدقائق.'],
      ['الحذف', 'من «منشوراتي» تقدر تلغي النشر (يتوقف الرابط فورًا ويُحذف المنشور بعد 30 يومًا إن لم تُعِد نشره) أو تحذفه نهائيًا. مشروعك على جهازك لا يتأثر.'],
      ['بلا تتبّع', 'لا نستخدم أدوات تحليلات، ولا إعلانات، ولا ملفات تعريف ارتباط لجهات خارجية، ولا حسابات. لا نسجّل مشاهدات المنشورات.'],
      ['الاستضافة', 'مثل أي موقع، قد يسجّل مزوّد الاستضافة بيانات طلبات تقنية عامة (مثل عنوان IP ونوع المتصفح) لأغراض التشغيل والأمان. هذه السجلات لا تحتوي على ملفاتك.'],
      ['المشاركة', 'عند الضغط على "مشاركة" يفتح نظام جهازك نافذة المشاركة، وأنت من يختار التطبيق والجهة. ردّة لا يرسل شيئاً بنفسه، ولا يعرف إن وصل الملف.'],
      ['التواصل والتغييرات', 'إذا تغيّرت هذه السياسة سنحدّث تاريخها أعلاه.'],
    ],
  },

  termsPage: {
    title: 'شروط الاستخدام',
    updated: 'آخر تحديث: 20 ديسمبر 2026',
    sections: [
      ['الخدمة', 'ردّة أداة مجانية تعمل في المتصفح لصنع ملفات ملصقات بصوت. لا يتطلب حساباً ولا دفعاً.'],
      ['محتواك', 'أنت مسؤول عن الصور والفيديوهات والأصوات التي تستخدمها، وعن امتلاكك حق استخدامها ومشاركتها. لا تستخدم ردّة لصنع محتوى يسيء لغيرك أو يخالف القانون.'],
      ['القوالب', 'رسومات القوالب وأصواتها أصلية، ويمكنك استخدام ما تصنعه منها بحرية.'],
      ['النشر في المجتمع', 'عند نشر ملصق تؤكد أن لديك حق نشره، وتسمح لأي شخص بسماعه وتحميله واستخدامه والتعديل على نسخة منه. لا تنشر محتوى يعرّف بأشخاص بدون إذنهم، أو يسيء أو يضايق، أو ينتهك حقوق غيرك. يحق للمشرفين إخفاء أو إزالة أي منشور. لا تعليقات ولا رسائل خاصة.'],
      ['واتساب', 'ردّة غير تابع لواتساب أو Meta. ميزات واتساب، ومنها صوت الملصقات، تخضع لشروطه وقد تختلف حسب الإصدار والجهاز.'],
      ['بلا ضمان', 'تُقدَّم الخدمة كما هي. نبذل جهدنا لتكون الملفات صحيحة، لكن لا نضمن عملها على كل جهاز أو إصدار. احتفظ بنسخ احتياطية من مشاريعك المهمة.'],
      ['البرمجيات المفتوحة', 'يستخدم ردّة مكتبات مفتوحة المصدر لكل منها ترخيصها، مذكورة في صفحة "عن ردّة".'],
    ],
  },

  aboutPage: {
    title: 'عن ردّة',
    lead: 'ردّة أداة مستقلة ومجانية لصنع ملصقات واتساب بالصوت، صُممت للعربية أولاً وتعمل بالكامل في المتصفح.',
    sections: [
      ['لماذا ردّة؟', 'الملصق الذي يُسمع يقول أكثر من الصورة. أردنا أداة جميلة وسريعة تصنع ذلك من الجوال مباشرة، بلا اشتراك ولا علامة مائية، وبلا رفع لملفاتك إلا إذا اخترت النشر في المجتمع.'],
      ['كيف يعمل', 'يستخدم ردّة تقنيات الويب الحديثة: ترميز الفيديو بالعتاد عبر WebCodecs عند توفره، وFFmpeg المترجم إلى WebAssembly كبديل، ونموذج U²-Net لإزالة الخلفية عبر ONNX Runtime. كل ذلك يعمل على جهازك.'],
      ['ما لا يفعله', 'لا يدخل إلى حساب واتساب، ولا يستخدم رموز QR أو بوتات أو واجهات خاصة، ولا يدّعي إضافة الملصق نيابة عنك.'],
    ],
    creditsTitle: 'برمجيات مفتوحة المصدر',
    credits: [
      ['FFmpeg.wasm (النواة)', 'GPL-2.0-or-later', 'https://github.com/ffmpegwasm/ffmpeg.wasm'],
      ['@ffmpeg/ffmpeg', 'MIT', 'https://github.com/ffmpegwasm/ffmpeg.wasm'],
      ['U²-Net (u2netp)', 'Apache-2.0', 'https://github.com/xuebinqin/U-2-Net'],
      ['ONNX Runtime Web', 'MIT', 'https://github.com/microsoft/onnxruntime'],
      ['Mediabunny', 'MPL-2.0', 'https://github.com/Vanilagy/mediabunny'],
      ['React', 'MIT', 'https://github.com/facebook/react'],
      ['Lucide', 'ISC', 'https://github.com/lucide-icons/lucide'],
      ['gifuct-js', 'MIT', 'https://github.com/matt-way/gifuct-js'],
      ['idb', 'ISC', 'https://github.com/jakearchibald/idb'],
      ['خطوط Alexandria وReadex Pro وTajawal وغيرها', 'SIL OFL 1.1', 'https://fontsource.org'],
    ],
  },

  notFound: { title: 'هذه الصفحة غير موجودة', text: 'ربما تغيّر الرابط. جرّب الصفحة الرئيسية أو افتح الاستوديو مباشرة.', home: 'الصفحة الرئيسية', studio: 'افتح الاستوديو' },
};

export type SiteCopy = typeof ar;

const en: SiteCopy = {
  brand: 'Radda',
  brandLatin: 'Radda',
  skip: 'Skip to content',
  nav: { home: 'Home', features: 'Features', how: 'How it works', templates: 'Templates', community: 'Community', faq: 'FAQ', start: 'Start creating', menu: 'Menu', close: 'Close menu' },
  communityShell: { title: 'Radda Community', lead: 'Sound stickers people shared as “Anonymous”. Listen, use one, or edit your own copy.', admin: 'Community moderation' },
  langName: 'العربية',
  langLabel: 'Language',
  themeDark: 'Dark theme',
  themeLight: 'Light theme',

  meta: {
    home: {
      title: 'Radda — Free WhatsApp sticker maker with sound',
      description: 'Make WhatsApp stickers with sound from your photos, videos, GIFs and voice. Completely free, no account, no watermark, and processed on your device.',
    },
    templates: { title: 'Sound sticker templates you can edit — Radda', description: 'Original WhatsApp sound sticker templates: funny, reactions, gaming, Arabic memes, animals and celebrations. Listen, then customise them for free.' },
    guide: { title: 'How to make a WhatsApp sticker with sound — Radda guide', description: 'Turn a video or photo into a WhatsApp sticker with sound on iPhone and Android, and what to do if the sound button is missing.' },
    privacy: { title: 'Privacy policy — Radda', description: 'Your files are processed on your device. A sticker is uploaded only when you choose to post it to Radda Community and confirm. No tracking, no ads, no account required.' },
    terms: { title: 'Terms of use — Radda', description: 'Terms of use for Radda, the free WhatsApp sound sticker maker.' },
    about: { title: 'About Radda', description: 'Radda is an independent, free sound sticker maker built on open web technology that runs on your device.' },
    community: { title: 'Radda Community — WhatsApp stickers with sound', description: 'Sound stickers people shared as “Anonymous”: listen, download, or edit your own copy in the Radda studio. Free, no account.' },
    post: { title: 'A sound sticker by “Anonymous” — Radda Community', description: 'A WhatsApp sticker with sound shared on Radda Community as “Anonymous”. Listen, use it or edit a copy.' },
    admin: { title: 'Radda Community moderation', description: 'Moderators only.' },
    notfound: { title: 'Page not found — Radda', description: 'We could not find this page.' },
  },

  hero: {
    title: 'Make your stickers speak.',
    rotating: ['Stickers in your voice', 'Stickers that sound like you', 'Turn your laugh into a sticker', 'Make your reply heard'],
    sub: 'Turn your photos and videos into WhatsApp stickers with the sound you love. Free and effortless.',
    cta: 'Create your sticker free',
    example: 'Try an example',
    facts: ['Completely free', 'No account', 'No watermark'],
    tapHint: 'Tap any sticker to hear it',
    chatName: 'Weekend crew',
    chatStatus: 'online',
    chatMsg1: 'Are you here?',
    chatMsg2: 'Be there in a minute 😅',
    play: 'Play sticker sound',
  },

  showcase: {
    kicker: 'Inside the studio',
    title: 'Every step is clear, from the first file to the final export',
    sub: 'These are real captures of the Radda editor, not mock-ups.',
    steps: [
      { id: 'video', label: 'Import video', text: 'Open a photo, video or GIF, then trim the part you want on the timeline.' },
      { id: 'audio', label: 'Pick the sound', text: "Use the clip's sound, record your voice, or add a file or effect and move it on the timeline." },
      { id: 'text', label: 'Write text', text: 'Arabic and English fonts, colours, outlines and shadows, with in and out animations per text.' },
      { id: 'background', label: 'Remove background', text: 'Automatic background removal for photos on your device, with eraser and restore brushes for details.' },
      { id: 'preview', label: 'Chat preview', text: 'See the sticker inside a chat bubble before you export.' },
      { id: 'export', label: 'Export', text: 'A WhatsApp-ready file with a preview of the actual final file, then download or share.' },
    ],
    play: 'Play tour',
    pause: 'Pause tour',
    alt: 'Radda studio capture: ',
  },

  features: {
    kicker: 'Features',
    title: 'Everything a sticker needs to be heard',
    items: {
      sound: { title: 'Stickers with sound', text: 'A sound that plays when the sticker is tapped in WhatsApp, timed the way you want.' },
      video: { title: 'Videos and GIFs to stickers', text: 'Cut the best three seconds from any clip or animated image.' },
      voice: { title: 'Record your voice', text: 'Record straight from the microphone and trim it in place.' },
      bg: { title: 'Remove backgrounds', text: 'Automatically for photos, and by hand with the eraser for any detail.' },
      text: { title: 'Animated text', text: 'Bounce, slide or zoom in, with a continuous shake or pulse.' },
      mix: { title: 'Edit and mix audio', text: 'Sound layers, pitch and speed, noise cleanup and voice effects.' },
      reactions: { title: 'Ready reactions', text: 'Original templates to start from, with every text and sound editable.' },
      local: { title: 'On your device', text: 'Editing happens on your device. We upload a sticker only when you choose to post it to the community and confirm.' },
      free: { title: 'Free and unlimited', text: 'Make as many stickers as you like, with no subscription and no watermark.' },
    },
  },

  how: {
    kicker: 'How it works',
    title: 'Four steps from your phone to the chat',
    steps: [
      { title: 'Upload a photo or video', text: 'From your gallery or files, or drag and drop on a computer.' },
      { title: 'Customise sticker and sound', text: 'Trim, write, remove the background and choose the sound that plays.' },
      { title: 'Export your file', text: 'A square MP4 with sound, ready to save or share.' },
      { title: 'Finish in WhatsApp', text: 'Stickers → Create → pick the clip → Original sound → Send.' },
    ],
    note: 'The last step happens inside WhatsApp itself; no website can add the sticker for you.',
  },

  playground: {
    kicker: 'Tap to listen',
    title: 'Sound stickers, ready for your twist',
    sub: 'Tap to hear. Each example is a real template that opens in the studio with its texts and sounds.',
    all: 'All',
    categories: { funny: 'Funny', reactions: 'Reactions', gaming: 'Gaming', memes: 'Arabic memes', animals: 'Animals', celebration: 'Celebration' },
    play: 'Play',
    pause: 'Pause',
    customize: 'Customise',
    customizeLabel: 'Customise this template in the studio: ',
  },

  free: {
    kicker: 'Free forever',
    title: 'No paid plan. No surprises.',
    text: 'Radda is completely free. There is no "pro" version hiding behind the buttons.',
    points: ['No premium plan', 'No subscriptions', 'No hidden fees', 'No watermarks', 'No required sign-up'],
  },

  privacy: {
    kicker: 'Privacy',
    title: 'Your files stay with you',
    text: 'Everything, from trimming video to removing backgrounds and encoding, happens inside your browser. We upload a sticker only when you choose to post it to the community and confirm, and even then only the finished sticker, never your original files.',
    points: [
      { title: 'Local processing', text: 'The video engine and the background model run on your device.' },
      { title: 'No tracking', text: 'No analytics, no ads, no third-party cookies.' },
      { title: 'Projects kept locally', text: 'Saved in your browser, with backup and delete whenever you want.' },
    ],
    more: 'Read the privacy policy',
  },

  faq: {
    kicker: 'FAQ',
    title: 'Answers before you ask',
    items: [
      {
        q: 'How do I make a WhatsApp sticker with sound?',
        a: 'Open the studio and pick a photo or video, add sound and text, then press "Prepare for WhatsApp" to export an MP4. In WhatsApp open Stickers → Create, pick the clip, then choose "Original sound".',
      },
      {
        q: 'Can Radda add the sticker to WhatsApp directly?',
        a: 'No. WhatsApp offers no official way for a website to add a sticker or sticker pack. Radda prepares a file with the right specs and you finish the sticker inside WhatsApp. Sharing to WhatsApp sends the file as a video; it does not install a sticker.',
      },
      {
        q: 'Does it work on iPhone and Android?',
        a: 'Yes, in Safari on iPhone, Chrome on Android and modern desktop browsers. Sticker sounds are a recent WhatsApp feature, so you may need to update the app.',
      },
      {
        q: 'Which files can I use?',
        a: 'Images: PNG, JPG, WebP, GIF and HEIC. Video: MP4, MOV and WebM. Sound: MP3, WAV, M4A, AAC, OGG and Opus, the sound of a video, or a microphone recording.',
      },
      {
        q: 'Are my files uploaded to a server?',
        a: 'No. All processing happens in your browser. The video engine and the background model are downloaded from the Radda site itself when needed, then run on your device. The one exception: if you choose “Public”, post a sticker to Radda Community and confirm, we upload the finished sticker and its preview only.',
      },
      {
        q: 'What is Radda Community?',
        a: 'An optional place to post your stickers as “Anonymous” so others can hear them, download them and edit a copy. Browsing needs no sign-up. Your stickers stay private unless you choose to post them. “Anonymous” means we show no name, but the sticker itself may identify you, so mind faces, voices and names.',
      },
      {
        q: 'Where are my stickers and projects saved?',
        a: 'Exported files go to your Downloads or Photos, as you choose. Projects are saved in your browser on this device, and you can back them up from "My projects". Clearing site data removes them.',
      },
      { q: 'Is it really free?', a: 'Yes. No subscription, no watermark, no account and no limit on how many stickers you make.' },
      {
        q: "I don't see the sound button in WhatsApp. What now?",
        a: 'Update WhatsApp first; the feature is new and may roll out gradually by device and country. Make sure you picked the clip from Stickers → Create, not from the attachment button, and that the clip has audible sound.',
      },
    ],
  },

  finale: { title: 'Your first sticker is a minute away.', text: 'Open the studio, pick a photo or video, and let your sticker speak.', cta: 'Create your sticker free' },

  footer: {
    tagline: 'WhatsApp stickers in your voice. Free, and on your device.',
    product: 'Product',
    studio: 'Studio',
    projects: 'My projects',
    help: 'Help',
    legal: 'Legal',
    independent: 'Radda is an independent product, not affiliated with or endorsed by WhatsApp or Meta. WhatsApp is a trademark of WhatsApp LLC.',
    made: 'Made with open web technology.',
  },

  templatesPage: {
    title: 'Sound sticker templates',
    sub: 'Original art and sounds made for Radda. Listen, then open any template in the studio and change everything in it.',
  },

  guidePage: {
    title: 'How to make a WhatsApp sticker with sound',
    sub: 'From file to chat, step by step.',
    studioTitle: 'In Radda',
    studioSteps: [
      'Open the studio and pick a photo, video or GIF, or start from a template.',
      'Trim to 10 seconds or less (3 seconds is ideal), then add texts and elements.',
      'In the Sound tab: the clip sound, an audio file, a recording or an effect.',
      'Press "Prepare for WhatsApp", then download or share the file.',
    ],
    whatsappTitle: 'In WhatsApp',
    install: {
      title: 'Install Radda on your device',
      lead: 'Add Radda to your Home Screen and it opens in its own window, like an app. Installing is optional and free.',
      button: 'Install Radda',
      installed: 'Radda is installed on this device.',
      ios: ['Open Radda in Safari.', 'Tap the Share button.', 'Choose "Add to Home Screen", then "Add".'],
      android: ['Open Radda in Chrome.', 'Tap "Install Radda" here if it appears, or open the ⋮ menu and choose "Install app" or "Add to Home screen".'],
      desktop: 'On a computer: in Chrome or Edge, click the install icon in the address bar.',
      offline: 'After you open the studio once, editing and the main export work without internet. Background removal and FFmpeg conversion need internet the first time, because they are not downloaded in advance.',
      note: 'The installed app is the same website in its own window: it gets no special WhatsApp permissions and cannot add stickers to WhatsApp for you.',
    },
    formatsTitle: 'What Radda exports',
    formats: [
      ['Square MP4 with sound', 'The main route: pick it in WhatsApp from Stickers → Create.'],
      ['PNG picture + M4A sound', 'If your WhatsApp version lets you import a sound file for a sticker.'],
      ['PNG and WebP', 'Transparent sticker images, still or animated.'],
      ['Sound only', 'M4A, Opus or WAV.'],
      ['Pack files', '512 WebP, 96 tray icon and Opus sound, for sticker-pack app developers.'],
    ],
    tryCta: 'Open the studio',
  },

  privacyPage: {
    title: 'Privacy policy',
    updated: 'Last updated: 20 December 2026',
    sections: [
      ['In short', 'The photos, videos and sounds you open are processed inside your browser. A sticker is uploaded only when you choose to post it to Radda Community and confirm. Opening the posting form, choosing “Public”, saving, exporting, sharing or cancelling uploads nothing.'],
      ['What happens to your files', 'When you open a file, your browser reads it from your device. Trimming, text, background removal, audio extraction and encoding all happen on your device. We never have a copy, except the finished sticker you choose to post.'],
      ['What is stored on your device', 'Saved projects and the current draft are stored in the browser database (IndexedDB) on this device, together with a copy of your latest exported file (for up to 7 days, or until the next export) so it is waiting when you come back from WhatsApp. Preferences such as language and theme are kept in local storage. You can delete all of it from Settings or by clearing site data.'],
      ['Files the site downloads', 'When needed, your browser downloads the video engine (FFmpeg) and the background-removal model from the Radda site itself, and may keep them for next time. Fonts are hosted on the same site too.'],
      ['Radda Community (optional)', 'If you post a sticker we upload only: the finished sticker file (the square MP4 you exported), a small preview image made from it, the title, category and tags you wrote, and optionally a copy without the text plus that text as editable values if you turn that on. We never upload your original files, trimmed or erased parts, hidden layers, the project, its edit history or file names. The server inspects each file and rejects location metadata.'],
      ['Visitor identity', 'To like or post, we create a necessary cookie (radda_guest) that ties your posts to this browser, and store only a hashed fingerprint of it. No name, email or phone number. Clearing site data loses control of your posts unless you kept the recovery code (we store only a one-way verifier of it).'],
      ['“Anonymous” is not total anonymity', 'We show no name, but the sticker itself may identify you, and anyone can download public stickers. Copies others saved can’t be recalled even if you delete the post.'],
      ['Abuse limits', 'To prevent flooding we compute a daily hashed fingerprint of the IP address with a secret salt that changes every day, used for posting and like limits. The IP address itself is not stored in the database.'],
      ['Reports and moderation', 'Reports are confidential and seen only by moderators. Moderators can hide or remove any post, and every action is logged. On removal or deletion the files are deleted from storage at once, but temporary copies may remain in browser or network caches for a few minutes.'],
      ['Deletion', 'From “My posts” you can unpublish (the link stops at once and the post is deleted after 30 days unless you publish it again) or delete it for good. Your project on this device is not affected.'],
      ['No tracking', 'We use no analytics, no ads, no third-party cookies and no accounts. Post views are not recorded.'],
      ['Hosting', 'Like any website, the hosting provider may log general technical request data (such as IP address and browser type) for operation and security. These logs never contain your files.'],
      ['Sharing', 'When you press "Share", your device opens its share sheet and you choose the app and the recipient. Radda never sends anything by itself, and cannot tell whether the file arrived.'],
      ['Changes', 'If this policy changes, the date above will change with it.'],
    ],
  },

  termsPage: {
    title: 'Terms of use',
    updated: 'Last updated: 20 December 2026',
    sections: [
      ['The service', 'Radda is a free, browser-based tool for making sound sticker files. It needs no account and no payment.'],
      ['Your content', 'You are responsible for the photos, videos and sounds you use, and for having the right to use and share them. Do not use Radda to make content that harms others or breaks the law.'],
      ['Templates', 'Template art and sounds are original, and you may freely use what you make from them.'],
      ['Posting to the community', 'When you post a sticker you confirm you have the right to post it, and you allow anyone to hear, download, use and edit a copy of it. Don’t post content that identifies people without their permission, that abuses or harasses, or that infringes others’ rights. Moderators may hide or remove any post. There are no comments or private messages.'],
      ['WhatsApp', 'Radda is not affiliated with WhatsApp or Meta. WhatsApp features, including sticker sounds, follow its own terms and may vary by version and device.'],
      ['No warranty', 'The service is provided as is. We work hard to produce correct files but cannot guarantee they work on every device or version. Keep backups of important projects.'],
      ['Open source', 'Radda uses open-source libraries, each under its own licence, listed on the About page.'],
    ],
  },

  aboutPage: {
    title: 'About Radda',
    lead: 'Radda is an independent, free maker of WhatsApp stickers with sound, designed Arabic-first and running entirely in the browser.',
    sections: [
      ['Why Radda?', 'A sticker you can hear says more than a picture. We wanted a fast, beautiful tool that does this straight from a phone, without a subscription, a watermark, or uploading your files unless you choose to post to the community.'],
      ['How it works', 'Radda uses modern web technology: hardware video encoding through WebCodecs where available, FFmpeg compiled to WebAssembly as a fallback, and a U²-Net model for background removal through ONNX Runtime. All of it runs on your device.'],
      ['What it does not do', 'It never signs in to WhatsApp, uses no QR codes, bots or private APIs, and never claims to add a sticker for you.'],
    ],
    creditsTitle: 'Open-source software',
    credits: [
      ['FFmpeg.wasm (core)', 'GPL-2.0-or-later', 'https://github.com/ffmpegwasm/ffmpeg.wasm'],
      ['@ffmpeg/ffmpeg', 'MIT', 'https://github.com/ffmpegwasm/ffmpeg.wasm'],
      ['U²-Net (u2netp)', 'Apache-2.0', 'https://github.com/xuebinqin/U-2-Net'],
      ['ONNX Runtime Web', 'MIT', 'https://github.com/microsoft/onnxruntime'],
      ['Mediabunny', 'MPL-2.0', 'https://github.com/Vanilagy/mediabunny'],
      ['React', 'MIT', 'https://github.com/facebook/react'],
      ['Lucide', 'ISC', 'https://github.com/lucide-icons/lucide'],
      ['gifuct-js', 'MIT', 'https://github.com/matt-way/gifuct-js'],
      ['idb', 'ISC', 'https://github.com/jakearchibald/idb'],
      ['Alexandria, Readex Pro, Tajawal and other fonts', 'SIL OFL 1.1', 'https://fontsource.org'],
    ],
  },

  notFound: { title: 'This page does not exist', text: 'The link may have changed. Try the home page or open the studio directly.', home: 'Home page', studio: 'Open the studio' },
};

export const COPY: Record<Lang, SiteCopy> = { ar, en };

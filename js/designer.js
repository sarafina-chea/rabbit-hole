/* Rabbit Hole: the house designer (Phase 1 rollout).
   Gives every aesthetic without a hand-made theme (themes.json) a look that makes sense for it:
   its name is matched to a family (goth, cottage, cyber, kawaii…), and the family supplies a palette
   and typefaces in the modern shared layout. Same aesthetic, same look, every time. Free: only
   Google Fonts, no outside service.
   Rule from the founder: a modern take on the era, never a costume of it. Dark backgrounds are
   fine where they fit (goth is black). */
(function () {
  // Typefaces: [family name, Google Fonts spec]
  const F = {
    bodoni: ['Bodoni Moda', 'Bodoni+Moda:ital,wght@0,400;0,500;0,600;1,400;1,500'],
    corm: ['Cormorant Garamond', 'Cormorant+Garamond:ital,wght@0,500;0,600;1,500;1,600'],
    srcserif: ['Source Serif 4', 'Source+Serif+4:wght@400;600'],
    fraunces: ['Fraunces', 'Fraunces:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500'],
    karla: ['Karla', 'Karla:wght@400;600'],
    fredoka: ['Fredoka', 'Fredoka:wght@500;600'],
    nunito: ['Nunito Sans', 'Nunito+Sans:wght@400;600'],
    chakra: ['Chakra Petch', 'Chakra+Petch:wght@500;600'],
    plex: ['IBM Plex Sans', 'IBM+Plex+Sans:wght@400;500'],
    syne: ['Syne', 'Syne:wght@600;700;800'],
    dmsans: ['DM Sans', 'DM+Sans:wght@400;500'],
    unbounded: ['Unbounded', 'Unbounded:wght@400;600'],
    manrope: ['Manrope', 'Manrope:wght@400;600'],
    archivoblack: ['Archivo Black', 'Archivo+Black'],
    archivo: ['Archivo', 'Archivo:wght@400;600'],
    gloock: ['Gloock', 'Gloock'],
    intertight: ['Inter Tight', 'Inter+Tight:wght@400;600'],
    isans: ['Instrument Sans', 'Instrument+Sans:wght@400;600'],
    iserif: ['Instrument Serif', 'Instrument+Serif:ital@0;1'],
    zilla: ['Zilla Slab', 'Zilla+Slab:wght@500;700'],
    work: ['Work Sans', 'Work+Sans:wght@400;500'],
    cinzel: ['Cinzel', 'Cinzel:wght@500;600'],
    crimson: ['Crimson Pro', 'Crimson+Pro:wght@400;600'],
    spacemono: ['Space Mono', 'Space+Mono:wght@400;700'],
    spacegro: ['Space Grotesk', 'Space+Grotesk:wght@400;600'],
    josefin: ['Josefin Sans', 'Josefin+Sans:wght@400;600'],
    anton: ['Anton', 'Anton'],
    silk: ['Silkscreen', 'Silkscreen:wght@400;700'],
    playfair: ['Playfair Display', 'Playfair+Display:ital,wght@0,500;0,600;1,500;1,600'],
    franklin: ['Libre Franklin', 'Libre+Franklin:wght@400;600'],
    dmserif: ['DM Serif Display', 'DM+Serif+Display:ital@0;1'],
    italiana: ['Italiana', 'Italiana'],
    marcellus: ['Marcellus', 'Marcellus'],
    young: ['Young Serif', 'Young+Serif'],
    rubik: ['Rubik', 'Rubik:wght@500;700;800'],
    shippori: ['Shippori Mincho', 'Shippori+Mincho:wght@500;700'],
    zenkaku: ['Zen Kaku Gothic New', 'Zen+Kaku+Gothic+New:wght@400;500;700']
  };
  // Typefaces whose long text reads well: the big intro paragraph may use the title face.
  const BOOKISH = new Set(['iserif', 'corm', 'playfair', 'bodoni', 'fraunces', 'dmserif', 'gloock', 'young', 'unbounded', 'shippori', 'srcserif', 'crimson']);
  const T = (h, b, w = 400, t = -0.01, s = 'normal') => ({ h, b, w, t, s });

  // Palettes: [background, text, accent, secondary, card surface]
  const FAM = {
    goth: { p: [['#0B0B0D', '#ECE8E1', '#C23A4E', '#2A2A30', '#151518'], ['#0E0B12', '#EAE4EE', '#A77BD6', '#2C2436', '#17131C'], ['#0A0A0A', '#F0EEEA', '#B9B2A6', '#262626', '#141414']],
      t: [T('bodoni', 'isans', 500), T('corm', 'isans', 600, 0), T('playfair', 'intertight', 500, -0.01, 'italic')] },
    darkacad: { p: [['#1B1613', '#EDE3D2', '#C29B62', '#4A3B2E', '#251F1A'], ['#141A16', '#E6E3D6', '#B49557', '#2F3A31', '#1C231E']],
      t: [T('corm', 'srcserif', 600, 0), T('playfair', 'crimson', 500)] },
    lightacad: { p: [['#F5EFE3', '#3B2F25', '#8A6A3F', '#DDCFB4', '#ECE4D3'], ['#F4F1EA', '#2E2B28', '#7C6A52', '#D9D2C2', '#EAE5DA']],
      t: [T('corm', 'srcserif', 600, 0), T('iserif', 'isans', 400)] },
    cottage: { p: [['#F3F0E6', '#2F3B2A', '#5E7D4A', '#E4D9B8', '#EAE6D8'], ['#F6F1E8', '#3A2E26', '#B0643F', '#E8D7BC', '#EEE6D8'], ['#F1F3EC', '#25332B', '#7A8F5C', '#D8E0C8', '#E6EADF']],
      t: [T('fraunces', 'karla', 600, -0.01), T('young', 'karla', 400)] },
    forest: { p: [['#141A15', '#E6E9DF', '#A3B86C', '#2A332A', '#1B231C'], ['#17140F', '#ECE5D8', '#C99A52', '#30291F', '#201B15']],
      t: [T('fraunces', 'karla', 600, -0.01), T('corm', 'karla', 600, 0)] },
    cute: { p: [['#FFF5F8', '#3A2440', '#E04F93', '#CDE8F6', '#FCE6EF'], ['#F7F6FF', '#2D2A4A', '#7C6CF0', '#FFD6E8', '#EEEBFF'], ['#FFF9EC', '#3A2A20', '#F08A5D', '#BDE6D8', '#FFEFD6']],
      t: [T('fredoka', 'nunito', 600, -0.01), T('rubik', 'nunito', 700, -0.02)] },
    pastelgoth: { p: [['#1C1520', '#F6EAF4', '#F29BD1', '#3A2C42', '#241B2A'], ['#F7EEF6', '#2A1B2E', '#B04FA0', '#EAD4EC', '#F0E2F0']],
      t: [T('fredoka', 'nunito', 600), T('syne', 'nunito', 700)] },
    romantic: { p: [['#FBF4F2', '#3B2328', '#C2566E', '#F2D4D9', '#F6E6E6'], ['#FAF6F1', '#352A2E', '#B07A8C', '#EBDCD3', '#F3EBE5']],
      t: [T('playfair', 'isans', 500, -0.01, 'italic'), T('corm', 'isans', 600, 0, 'italic')] },
    ethereal: { p: [['#F6F3FA', '#2E2A44', '#8E7CC3', '#E3DDF3', '#EEE9F6'], ['#F2F6F8', '#26323A', '#6F9FB8', '#DCE8EE', '#E8EFF2']],
      t: [T('italiana', 'isans', 400, 0.02), T('corm', 'isans', 500, 0, 'italic')] },
    glam: { p: [['#FFF2F7', '#2A0F1F', '#E3268C', '#FFD1E6', '#FFE4F0'], ['#FDF0F6', '#33102A', '#C2188A', '#F7C6E0', '#FADDEC']],
      t: [T('playfair', 'dmsans', 600, -0.01, 'italic'), T('unbounded', 'dmsans', 600, -0.02)] },
    cyber: { p: [['#0A0F14', '#E3F2F5', '#2BD9C9', '#1B2A33', '#111A21'], ['#0B0B12', '#ECEBFA', '#FF3E8A', '#22223A', '#14141F'], ['#0C1110', '#E2F0E6', '#7CFF6B', '#1E2C24', '#121A16']],
      t: [T('chakra', 'plex', 600, 0), T('spacegro', 'plex', 600, -0.02)] },
    neon: { p: [['#140F24', '#F2E9FF', '#FF5FC8', '#2C2350', '#1C1633'], ['#0F1324', '#E9F0FF', '#3FE0FF', '#232B52', '#161C36']],
      t: [T('syne', 'dmsans', 700, -0.01), T('unbounded', 'dmsans', 600, -0.02)] },
    chrome: { p: [['#EEF1F5', '#1B1E3A', '#3B6CFF', '#D6DCE8', '#E4E8EF'], ['#EEF6F6', '#14303A', '#1BA7A0', '#CFE7E8', '#E2EEEF'], ['#F4F0F7', '#2A1E3A', '#D64FB0', '#E3D7EE', '#ECE4F2']],
      t: [T('unbounded', 'manrope', 600, -0.02), T('syne', 'manrope', 700)] },
    punk: { p: [['#111111', '#F1EFEA', '#E8473A', '#2B2B2B', '#1A1A1A'], ['#121212', '#EEEEEA', '#D7F205', '#2A2A2A', '#1B1B1B'], ['#0F0F10', '#ECEAE6', '#EE5BA8', '#2A2A2E', '#19191B']],
      t: [T('archivoblack', 'archivo', 400, -0.02), T('anton', 'archivo', 400, 0.01)] },
    retro: { p: [['#F6EEDF', '#3A2618', '#C2551E', '#E9C77B', '#EFE3CC'], ['#F3EEE2', '#22313A', '#2E7D7A', '#F0C27B', '#EAE2D0'], ['#F7EDE4', '#3B1F2B', '#C2453D', '#F2B880', '#F0E0D2']],
      t: [T('gloock', 'karla', 400, -0.01), T('dmserif', 'dmsans', 400)] },
    luxe: { p: [['#F7F5F2', '#151515', '#8C7355', '#E3DDD3', '#EFECE7'], ['#F4F1EC', '#1C2230', '#7B6A4E', '#DED7CB', '#EBE6DE'], ['#121212', '#EFECE6', '#C8B08A', '#2A2826', '#1A1918']],
      t: [T('bodoni', 'intertight', 400, -0.01), T('italiana', 'intertight', 400, 0.02)] },
    minimal: { p: [['#F5F5F2', '#1E1E1E', '#4F6D7A', '#DFE3E2', '#ECECE8'], ['#F4F2EE', '#2A2724', '#9A7B5F', '#E2DCD2', '#EBE7E0']],
      t: [T('isans', 'isans', 600, -0.02), T('intertight', 'intertight', 600, -0.03)] },
    summer: { p: [['#F4F7F4', '#173B45', '#E0743A', '#A9DCD5', '#E6F1EE'], ['#FBF6EC', '#22374A', '#E65F5C', '#F6D7A7', '#F3EADB']],
      t: [T('fraunces', 'dmsans', 700, -0.02), T('young', 'dmsans', 400)] },
    nautical: { p: [['#F6F6F2', '#14253D', '#B5333A', '#CBD8E6', '#EBEEEE'], ['#F5F3EE', '#1D2B3A', '#2F6690', '#D9E2EA', '#ECEEEC']],
      t: [T('playfair', 'franklin', 600, -0.01), T('dmserif', 'franklin', 400)] },
    western: { p: [['#F2EADD', '#2E2118', '#A4462B', '#D9C29C', '#EADFCC'], ['#F1ECE4', '#26303A', '#9C3D2E', '#CFC6B4', '#E6E0D4']],
      t: [T('zilla', 'work', 700, -0.01), T('gloock', 'work', 400)] },
    regionalgothic: { p: [['#1A1916', '#E6E1D6', '#B08C58', '#2E2C27', '#22211D'], ['#EAE6DC', '#26231F', '#6E5B3E', '#D2CBBB', '#E1DCD0']],
      t: [T('zilla', 'crimson', 500), T('iserif', 'crimson', 400)] },
    myth: { p: [['#EFE9DD', '#2B2420', '#7A2E2E', '#CFC2A5', '#E6DECD'], ['#14161C', '#E8E2D4', '#C2A15E', '#2A2E38', '#1B1E26']],
      t: [T('cinzel', 'crimson', 600, 0.02), T('marcellus', 'crimson', 400, 0.02)] },
    victorian: { p: [['#F3EEE6', '#2B2228', '#7D3B4F', '#DCCFCB', '#EBE3DC'], ['#EEF1EE', '#23302B', '#7B6A3A', '#D5DDD5', '#E4E9E4']],
      t: [T('playfair', 'crimson', 600), T('corm', 'crimson', 600, 0)] },
    horror: { p: [['#121412', '#E2E5DE', '#B5C93E', '#262A25', '#1A1D19'], ['#0E0D0D', '#E9E4E0', '#D9453A', '#2A2524', '#171515']],
      t: [T('spacemono', 'plex', 700, -0.02), T('anton', 'plex', 400, 0.01)] },
    dreamweird: { p: [['#EEF0F7', '#2A2E4A', '#5A69CF', '#D5DAF0', '#E3E7F4'], ['#F2F2EC', '#2E3328', '#6F8238', '#DDE3CC', '#E7EADF']],
      t: [T('spacemono', 'spacegro', 700, -0.02), T('syne', 'spacegro', 600)] },
    noir: { p: [['#0E0E0E', '#EDEDED', '#BDBDBD', '#262626', '#171717'], ['#121314', '#ECEBE7', '#C9B27C', '#2A2B2D', '#1B1C1E']],
      t: [T('bodoni', 'intertight', 500, -0.01), T('josefin', 'josefin', 600, 0.06)] },
    deco: { p: [['#11161F', '#EFE7D4', '#C9A45C', '#283142', '#182030'], ['#F3EFE6', '#1A1F2B', '#A8823F', '#DCD3BF', '#EAE4D6'], ['#0E0E0E', '#EDEDED', '#BDBDBD', '#262626', '#171717']],
      t: [T('josefin', 'josefin', 600, 0.06), T('marcellus', 'josefin', 400, 0.08)] },
    street: { p: [['#F2F2F0', '#111111', '#E5560A', '#D8D8D4', '#E7E7E3'], ['#101010', '#F0F0EC', '#F2C200', '#262626', '#181818']],
      t: [T('anton', 'intertight', 400, 0.01), T('archivoblack', 'intertight', 400, -0.02)] },
    pixel: { p: [['#0F1020', '#EDEBFF', '#6CF06C', '#262A4A', '#171A30'], ['#F1F0EA', '#1D1D2B', '#D43B2E', '#D8D6CC', '#E7E5DD']],
      t: [T('silk', 'spacegro', 700, 0), T('spacemono', 'spacegro', 700, -0.02)] },
    glitch: { p: [['#0E0E10', '#EDEDED', '#00E0FF', '#26262B', '#17171A'], ['#F2F2F2', '#111111', '#2A2AE8', '#DADADA', '#E6E6E6']],
      t: [T('spacemono', 'spacegro', 700, -0.02), T('silk', 'spacegro', 400, 0)] },
    pop: { p: [['#FFF8E7', '#1F1A3D', '#F0306F', '#FFD43B', '#FFF0C7'], ['#F4FBFF', '#1B1B3A', '#F0521A', '#7ED6FF', '#E5F5FF'], ['#FFF4FA', '#2B1036', '#8E3BFF', '#FFE14D', '#FFE6F2']],
      t: [T('rubik', 'dmsans', 800, -0.03), T('syne', 'dmsans', 800, -0.01)] },
    disco: { p: [['#120E18', '#F3EEF8', '#E9B949', '#2E2340', '#1B1524'], ['#0D0D0D', '#F2F2F2', '#C0FF3E', '#262626', '#161616']],
      t: [T('syne', 'dmsans', 800, -0.02), T('unbounded', 'dmsans', 600, -0.02)] },
    celestial: { p: [['#0C1024', '#E8E9F5', '#F2C94C', '#212849', '#141A36'], ['#0F0E1A', '#EEEAF7', '#B79CFF', '#26223F', '#17152A']],
      t: [T('corm', 'dmsans', 500, 0, 'italic'), T('syne', 'dmsans', 600, 0)] },
    spaceage: { p: [['#F3EFE6', '#1E2433', '#D4502A', '#A7D3D9', '#EAE5DA']],
      t: [T('unbounded', 'dmsans', 600, -0.02), T('syne', 'dmsans', 700)] },
    steam: { p: [['#1A1714', '#EAE1D3', '#C99550', '#3A322A', '#231F1B'], ['#EDE6DA', '#2A231E', '#8C5A2B', '#D3C4AB', '#E4DACA']],
      t: [T('zilla', 'work', 700), T('cinzel', 'work', 600, 0.02)] },
    japan: { p: [['#F4F0E8', '#25201C', '#C0392B', '#E2D6C2', '#ECE5D8'], ['#F3F2EE', '#1F2A36', '#3D6A8E', '#DCE0E3', '#E8E9E6']],
      t: [T('shippori', 'zenkaku', 700, 0.02), T('zenkaku', 'zenkaku', 700, -0.02)] },
    china: { p: [['#F3EEE4', '#221E1B', '#B22D2D', '#D9CBB3', '#EAE3D6'], ['#EEF0EC', '#1C2A2A', '#2F6F62', '#D3DDD6', '#E4E9E4']],
      t: [T('shippori', 'isans', 700, 0.02), T('corm', 'isans', 600, 0)] },
    art: { p: [['#F5F3EE', '#1E1C1A', '#B5532E', '#E0D9CC', '#ECE8E0'], ['#F2F2EE', '#1A1E24', '#2E5BBA', '#DADDE2', '#E7E8E4']],
      t: [T('iserif', 'isans', 400, -0.01), T('playfair', 'isans', 500, -0.01, 'italic')] },
    modernist: { p: [['#F2F0EA', '#111111', '#D8352A', '#F2C230', '#E6E3DA'], ['#EDEDED', '#121212', '#2448C7', '#D6D6D6', '#E1E1E1']],
      t: [T('archivoblack', 'intertight', 400, -0.03), T('intertight', 'intertight', 600, -0.04)] },
    soviet: { p: [['#EFEBE2', '#1C1C1C', '#C8102E', '#D9D2C2', '#E6E1D5'], ['#1A1A1A', '#EDE9E0', '#D4A017', '#2C2C2C', '#222222']],
      t: [T('anton', 'intertight', 400, 0.02), T('archivoblack', 'intertight', 400, -0.01)] },
    latino: { p: [['#FFF6EA', '#2A1A12', '#D63A24', '#F6C445', '#FCEBD3'], ['#F2FBF7', '#14322B', '#D93C72', '#7ED3B2', '#E2F5EE']],
      t: [T('rubik', 'dmsans', 700, -0.02), T('fraunces', 'dmsans', 700, -0.01)] },
    earthy: { p: [['#F3ECE0', '#33281F', '#A85A33', '#D8C3A0', '#EAE0D0'], ['#EFEDE3', '#2C3226', '#6F7C42', '#D9D6C0', '#E5E3D6']],
      t: [T('fraunces', 'karla', 500, -0.01, 'italic'), T('young', 'karla', 400)] },
    lofi: { p: [['#F1ECE4', '#2C2A2E', '#B85A60', '#D8CBB8', '#E8E1D6'], ['#EFEDE6', '#263238', '#4E7F7B', '#D4D9CF', '#E5E5DD']],
      t: [T('dmserif', 'dmsans', 400), T('fraunces', 'dmsans', 400, -0.01, 'italic')] },
    autumn: { p: [['#F4ECE1', '#2F221A', '#B0501F', '#E3C79A', '#ECE0CF'], ['#1C1612', '#EFE5D8', '#D98A3D', '#3A2E25', '#251E18']],
      t: [T('fraunces', 'karla', 600, -0.01), T('gloock', 'karla', 400)] },
    winter: { p: [['#F1F4F7', '#1C2633', '#4C7FA8', '#D6E1EA', '#E6ECF1'], ['#F6F2F0', '#2A1F1F', '#B0303A', '#DDE6DF', '#ECE7E3']],
      t: [T('fraunces', 'dmsans', 500, -0.01), T('playfair', 'dmsans', 600)] },
    editorial: { p: [['#F6F4EF', '#1F1D1A', '#A0522D', '#E2DCD0', '#EDEAE3'], ['#F3F5F4', '#1B2522', '#2F7A6B', '#D7E0DC', '#E6EBE8'], ['#F5F3F7', '#221E2B', '#6A4FB0', '#DFD9E8', '#EBE7F0'],
      ['#F7F3EE', '#2B211C', '#C04A3B', '#E8D8C8', '#EFE6DC'], ['#F2F4F7', '#1A2230', '#2F5FA8', '#D8DEE8', '#E6EAF0'], ['#16171A', '#ECEAE5', '#D9A441', '#2A2C31', '#1E2024']],
      t: [T('iserif', 'isans', 400), T('fraunces', 'karla', 600), T('dmserif', 'dmsans', 400), T('gloock', 'karla', 400), T('syne', 'dmsans', 700), T('playfair', 'franklin', 600)] }
  };

  // Name → family. The first rule that matches wins, so the specific ones come first.
  const RULES = [
    [/dungeonpunk/, 'myth'], [/afrofutur|indigenous futur/, 'celestial'], [/soft club/, 'chrome'], [/aeropittura/, 'art'], [/deconstructiv/, 'modernist'], [/\bdecora\b/, 'cute'], [/cholo|cholombiano/, 'street'],
    [/dark academia|darkest academia/, 'darkacad'],
    [/academia|studyblr|poetcore|scholastic/, 'lightacad'],
    [/pastel go(th|re)|pastel grunge|yami kawaii|dokukawaii|gurokawa|jirai|kuromi|menhera|traumacore|creepy cute|morute|dark girly/, 'pastelgoth'],
    [/(southern|midwest|australian|new england|suburban|regional|appalachian|southern french) gothic/, 'regionalgothic'],
    [/gothic architecture|visigothic/, 'myth'],
    [/goth|vampire|deathrock|dark cabaret|black metal|witch house|fallen angel|devilcore|succubus|dark romantic|darksynth|dark fantasy|dark circus|decadence|batcave/, 'goth'],
    [/goblin|witch|crowcore|moss|forestpunk|dark naturalism|strega|werewolf|cryptid|changeling|fairy grunge|dark nautical/, 'forest'],
    [/steampunk|dieselpunk|clockpunk|teslapunk|junkpunk|industrial|mad scientist|rusty|raw industrial/, 'steam'],
    [/space age|atomic|googie|retrofutur|raygun|rocketpunk|atompunk|space western|space cowgirl|cassette futurism|jetsons/, 'spaceage'],
    [/celestial|galaxy|cosmic|cosmism|astronomy|lunar|spacecore|astral|aetherpunk|uchuu|stargirl/, 'celestial'],
    [/cybertwee|cyberprep|cyberbabes|cyberpop|cyber angel|cyber stylin|y2k|y3k|frutiger|\baero|glassmorph|chromecore|clear tech|millennium|silicon dreams|cyberminimal|technozen|skeuomorph|neumorph|\bholo|bubbleglam|claymorph|med-tech/, 'chrome'],
    [/cyber|techwear|tacticool|biopunk|mecha|robotcore|sinofuturism|gulf futurism|hexatron|neon noir|sigil|opium|draincore|corporate cyberspace|divine machinery|metalheart/, 'cyber'],
    [/vaporwave|vaporgoth|synthwave|outrun|future funk|mallsoft|signalwave|simpsonwave|slushwave|laser grid|seapunk|vectorheart|neon|sovietwave|keller synth|doomerwave|yuppiewave|tradwave|\bnightcore|trillwave|palewave|vector/, 'neon'],
    [/disco|rave|club|italo|techno|eurodisco|electroclash|gabber|hands up|tecktonik|kandi|acid house|uk garage|junglist|freetekno|sextrance|bubblegum dance|party rock|glam rock|new beat|electronic body|hair metal|krocha|madchester/, 'disco'],
    [/horror|zombie|splatter|slasher|grindhouse|b-movie|cannibal|gore|plague|apocalyp|necro|jiangshi|analog|halloween|dead inside|lobotomy|medicalcore|meatcore|hauntology|goreweb|devil/, 'horror'],
    [/weirdcore|dreamcore|liminal|dreampunk|nostalgiacore|poolcore|dazecore|backrooms|sleepcore|webcore|internet awesome/, 'dreamweird'],
    [/8-bit|16-bit|1-bit|pixel|arcade|gamer|pc-98|cga|ega graphics|zx spectrum|low poly|programmer art|demoscene|mlg|otaku|nerd|geek/, 'pixel'],
    [/glitch|net\.art|old web|deep fried|meme|blogspot|glitter graphics|flashesque|xerox|jumbled font|lolcore|heart emoji|cherry emoji|tumblr|bootleg|mail art|wanted pages|fotonight|pen & pixel/, 'glitch'],
    [/film noir|neo noir|\bnoir\b|femme fatale|golden age of detective|spy fiction|heistcore|mafia/, 'noir'],
    [/art deco|deco-luxe|disco deco|decoplex|decopunk|\bdeco\b|gatsby|roaring|flapper|streamline|hollywood regency|old hollywood|electro swing|swingjugend|garçonne|weimar|cabaret|burlesque|femme fatale|film noir|noir|jazz|casino|heistcore|mafia|spy fiction|golden age of detective/, 'deco'],
    [/barbie|bimbo|baddie|bling|girly kei|gyaru|ganguro|hime|agejo|pink pilates|pink princess|boujee|playboy|bombshell|rockstar gf|brat summer|bubblegum bitch|erokawa|candy sleaze|trailer park princess|shoe diva|dollar|asian baby girl|xo\b/, 'glam'],
    [/kawaii|cute|fairy kei|decora|sanrio|babycore|candy|bubblegum|sweet|yume|moe\b|neko|kitdere|lulicore|toyism|preschool|soft girl|cloudcore|marshmallow|peach girl|strawberry|puppygirl|unicorn|sparkledog|mizuiro|danish pastel|wishcore|nyashka/, 'cute'],
    [/pop art|kitsch|maximal|memphis|dopamine|clown|kidcore|funfair|fairground|campcore|colorful|neo-pop|superflat|snackwave|bright|polychrome|clutter|stickerbomb|blob|toy|80s workout|four colors|colorido|wacky|radical design|protein packaging/, 'pop'],
    [/coquette|ballet|dollette|dolly|doll\b|dollcore|lolita|princess|royalcore|otome|regencycore|southern belle|tradcath|tradwife|preacher|french girly|parisian girly|pink parisian|lovecore|delicate|romantic|living doll|slavic doll|rococo|shoujo|teen crush|girls' sleepover|valentine/, 'romantic'],
    [/fairy|angel|ethereal|dreamy|whimsy|wonderland|mermaid|tranquil|golden hour|hopecore|xpiritual|bloomcore|fawncore/, 'ethereal'],
    [/old money|quiet luxury|luxe|luxury|monochrome|sprezzatura|riviera|french girl|parisian|uptown|bon chic|sloanie|cayetana|pijo|yuppie|power dressing|office siren|mob wife|downtown girl|that girl|black dandy|dandy|new look|chic modernist|fashion|archive|antwerp/, 'luxe'],
    [/nautical|preppy|prep\b|ivy|tennis|sailor|coastal grandmother|coastal style|yacht|crafty prep|playground prep|cyberprep|amekaji/, 'nautical'],
    [/cottage|garden|farm|prairie|picnic|honeycore|cabincore|grandma|grandmillennial|british countryside|naturecore|mori kei|countryside|rustic|shabby|french provincial|tuscan|mushroom|solarpunk|spring|easter|zakopane|seiz breur/, 'cottage'],
    [/punk|grunge|metal|emo\b|emo$|scene|hardcore|riot grrrl|skinhead|oi!|post-punk|rivethead|horrorcore|juggalo|trap metal|rockers|rokku|kinderwhore|sharpies|suedehead|teddy boy|bondage|leather|visual kei|angura/, 'punk'],
    [/hip-hop|hip hop|rap\b|drill|swag|b-boy|street|skater|skate|roadman|chav|hypebeast|trill|jiggy|urban|grime|phonk|graffiti|92i|lowrider|cholo|pachuco|ultras|casuals|eshay|sportsbrut|blokecore|blokette|jock|racaille|talahon|maranza|ned\b|bogan|cani|choni|chonga|flaite|swenkas|skhothane|la sape|bills/, 'street'],
    [/soviet|communist|socialist|sots art|prl|ostalgie|yugo|slavic|russian|gopnik|dresiarz|totalitarian|natowave|martial|chernukha|new partisans|neue slowenische/, 'soviet'],
    [/bauhaus|de stijl|international typographic|swiss|constructivism|brutalis|suprematism|flat design|plakatstil|polish poster|modernism|modernist|op art|minimal wave|factory pomo|purism|precisionism|vorticism|futurism|zenitism|signalism|supergraphic|neubrutal|nu-brutal|ugly chic|new ugly/, 'modernist'],
    [/japan|showa|heisei|taisho|shibuya|kei\b|ukiyo|heian|kissaten|sukeban|yanki|bosozoku|dekotora|wota|denpa|city pop|summer matsuri|wabi|japandi|tokusatsu|ouji|takenokozoku|bankara|ishoku|manba|nanchatte|subcul/, 'japan'],
    [/chinese|china|dynasty|shan shui|wuxia|guochao|qianxi|qingleng|shuimo|dunhuang|jiangnan|han-yang|neo-chinese|song dynasty|tang dynasty|qin and|wei and jin|shenxian|red shambhala|chunyu|huang-mao|shamate|yanqing|chinoiserie|silkpunk|geng-geng|chuugoku/, 'china'],
    [/medieval|knight|viking|byzantine|ancient|egypt|hellenic|greek|romanesque|celtic|norse|fantasy|dragon|wizard|\bbard|dungeon|heroic|sandalpunk|stonepunk|bronze age|manueline|mudéjar|ice and fire|magician|tudor|northerness|neofolk/, 'myth'],
    [/victorian|edwardian|regency|gustavian|biedermeier|imperial|royal|aristocrat|empire style|gibson|incroyables|haussmann|gay nineties|romanov|classicism|neoclassic|baroque|georgian/, 'victorian'],
    [/impression|cubism|surreal|expression|fauv|symbolism|realism|dada|renaissance|mannerism|pre-raphaelite|romanticism|aestheticism|school|golden age|nouveau|art hoe|artcore|figuration|arte povera|art singulier|synthetism|muralism|costumbrismo|japonisme|orientalism|turquerie|lowbrow|caricaturism|ligne claire|fleischer|art fiduciaire|aeropittura|photorealism|modernisme|noucentisme|young poland|mission school|glasgow style|art style|heidelberg/, 'art'],
    [/western|cowboy|cowgirl|country|americana|route 66|ranch|rodeo|southwestern|buckle bunny|gaucho|lumberjack|cuntry|yallternative|hot rod|canadiana|australiana|kiwiana|genericana|kustom/, 'western'],
    [/autumn|thanksgiving|grocery girl fall|christian girl autumn/, 'autumn'],
    [/winter|christmas|snow|après-ski|oktoberfest/, 'winter'],
    [/50s|60s|70s|retro|vintage|diner|mid-century|rockabilly|greaser|pin-up|\bmod\b|mod revival|groov|flower power|yé-yé|bobby|sunshine pop|suburbia|psychedel|funk|northern soul|zazou|stilyagi|recession pop|britpop|cool britannia|new wave|new romantic|beatnik|halbstarke|raggare|paninaro|poster gal|gamine/, 'retro'],
    [/mexic|chicano|latin|brazil|carnival|cumbi|muertos|tropicália|chicha|fileteado|tango|neoperreo|cholombiano|buchón|cacareco|majismo|pokero|manguebeat|movida|quinqui|bravú|paty de sp|udoli|colombia/, 'latino'],
    [/beach|summer|tropic|surf|coastal|island|tiki|coconut|hawai|mediterranean|vacation|ocean|sea\b|key west|tomato girl|beach day|pacific/, 'summer'],
    [/boho|hippie|granola|earth|folk|gorpcore|craft|safari|rainforest|geo-boho|lagenlook|bohemian|ethno|indigenous|afro|vulture|modern primitive|new primitivism/, 'earthy'],
    [/cozy|cosy|hygge|lo-fi|lofi|café|cafe|coffee|indie|twee|comfy|bookish|soft boy|dadcore|grandpa|paperback|thought daughter|cinnamon|nordic|scandi|sad\b|sadboi|sadgirl|olderbrother|hipster|normcore|minimal|clean|avant basic|acubi|zen|subversive basics|basic|corpcore|corporate|office/, 'lofi']
  ];
  // Names the rules can't read: assigned by hand.
  const NAMES = {"2 tone": "punk", "rude boy": "punk", "psychobilly": "punk", "biker": "punk", "motorcore": "punk", "trashcore": "punk", "trxsh": "punk", "shitcore": "punk", "queercore": "punk", "taqwacore": "punk", "basque radical rock": "punk", "rocker grrl diva": "punk", "rebels": "punk", "no wave": "punk", "e-boy": "punk", "e-girl": "punk", "2020 alt": "punk", "gloomcore": "goth", "burtonesque": "goth", "2010s dark fandom": "goth", "karasu zoku": "goth", "starrflesh": "goth", "ghostcore": "goth", "twilightcore": "forest", "yanderecore": "pastelgoth", "heroin chic": "luxe", "waif": "luxe", "hedi boy": "luxe", "logomania": "luxe", "money art": "luxe", "metrosexual": "luxe", "peacock revolution": "luxe", "yakuza aesthetic": "japan", "jojifuku": "japan", "hadeko": "japan", "magical girl": "cute", "animecore": "cute", "animegrind": "cute", "animesque": "cute", "weeaboo": "cute", "femboy": "cute", "bubble bujo": "cute", "acid pixie": "cute", "peeps": "cute", "maid": "romantic", "maidcore": "romantic", "jersey maid": "romantic", "wonyoungism": "romantic", "kkonminam": "romantic", "2014 girly": "romantic", "girl-next-door": "romantic", "portuguese girlie": "romantic", "aliencore": "cyber", "abstract tech": "cyber", "hexd": "cyber", "acid graphics": "neon", "sizz": "neon", "pc music": "chrome", "2000s yoga mom": "chrome", "adventure pulp": "earthy", "adventurecore": "earthy", "military chic": "earthy", "soft colonial wanderlust": "earthy", "agro style": "earthy", "wartime austerity": "soviet", "laborwave": "soviet", "fisherman aesthetic": "nautical", "piratecore": "nautical", "euphoria": "glam", "girl crush": "glam", "drag queen": "glam", "ballroom culture": "glam", "choco girl": "glam", "glamoubilly": "glam", "glamfur": "glam", "sour era aesthetic": "glam", "curly girly": "glam", "mary sue": "glam", "bro hoe": "glam", "tomboy": "street", "90s cool": "street", "too cool": "street", "mall ninja": "street", "ah beng": "street", "alay": "street", "jejemon": "street", "jologs": "street", "trẻ trâu": "street", "hnakki": "street", "herki": "street", "fjortis": "street", "flogger": "street", "truzzo": "street", "pițipoancă": "street", "cocalar": "street", "dizelaši": "street", "bakala": "street", "guido": "street", "wixa": "street", "partille-johnny": "street", "raxet": "street", "rolinga": "street", "pissikset": "street", "milipili": "street", "minet": "street", "yabi": "street", "spicers": "street", "bikiniarze": "street", "apaçi": "street", "ballhog": "street", "barber beats": "street", "kmeng steav": "street", "sa-koy": "street", "rad dog": "street", "buffalo style": "street", "live laugh love": "lofi", "sepia blur": "lofi", "lomo": "lofi", "gen-x home": "lofi", "frazzled english woman": "lofi", "menocore": "lofi", "pianocore": "lofi", "performative male": "lofi", "hipness purgatory": "lofi", "vanilla girl": "minimal", "eco-beige": "minimal", "thai modern": "minimal", "vsco girl": "summer", "fruittari": "summer", "tropideco": "summer", "juminocore": "summer", "gamblecore": "deco", "trinketcore": "pop", "themed spaces": "pop", "photo playground": "pop", "plazacore": "pop", "popdrenge": "pop", "belgian popcorn": "pop", "pasteloza": "pop", "avantropop": "pop", "bodikon": "disco", "brostep": "disco", "2010s dark fandom_": "disco", "freakbeat": "retro", "poppare": "retro", "mochette": "retro", "soft countriana": "western", "saint patrick's day": "cottage", "dionysism": "myth", "mandrake": "myth", "are-bure-boke": "modernist", "galician typography": "modernist", "pomo faux ruins": "modernist", "imparsthetic": "modernist"};
  // A few are better as minimal than cozy.
  const MINIMAL = /minimal|clean|avant basic|acubi|\bzen\b|subversive basics|scandinavian design|corpcore|normcore|japandi/;

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  function familyOf(title) {
    const k = String(title || '').toLowerCase();
    if (NAMES[k]) return NAMES[k];
    if (MINIMAL.test(k) && !/goth|punk|cyber|kawaii/.test(k)) return 'minimal';
    for (const [re, fam] of RULES) if (re.test(k)) return fam;
    return 'editorial';
  }

  function design(title) {
    const fam = familyOf(title), f = FAM[fam], h = hash(String(title || '').toLowerCase());
    const [bg, fg, accent, secondary, surface] = f.p[h % f.p.length];
    const t = f.t[(h >>> 8) % f.t.length];
    const [hf, hs] = F[t.h], [bf, bs] = F[t.b];
    return {
      layout: 'modern', family: fam,
      background: bg, foreground: fg, accent, secondary, surface,
      headingFont: hf, bodyFont: bf, accentFont: hf,
      fontSpecs: hs === bs ? [hs] : [hs, bs],
      titleWeight: t.w, titleTracking: t.t, titleStyle: t.s,
      leadFont: BOOKISH.has(t.h) ? 'heading' : 'body',
      borderRadius: 10, spacing: 1, texture: 'none', hero: 'poster', density: 'balanced', decorations: [], imageTreatment: 'natural', rationale: ''
    };
  }

  window.RH_DESIGNER = { design, familyOf, FAMILIES: Object.keys(FAM) };
})();

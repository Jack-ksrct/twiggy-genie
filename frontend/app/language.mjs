// Normalize supported, romanized meal requests before the shared safety checks.
// Never infer checkout consent from a translation. The browser checks raw replies.
const ingredientNames = {
  verkadalai: 'peanut',
  verkkadalai: 'peanut',
  nilakadalai: 'peanut',
  muttai: 'egg',
  mutta: 'egg',
  paal: 'milk',
  mundhiri: 'cashew',
  munthiri: 'cashew',
  eral: 'prawn',
  iraal: 'prawn',
  meen: 'fish',
  kozhi: 'chicken',
  gothumai: 'wheat',
}
const ingredients = new RegExp(
  '\\b(' + Object.keys(ingredientNames).join('|') + ')(?:yum|um)?\\b',
  'g',
)
// Common Tamil and Hindi meal words. Anything still in those scripts after
// translation is reported as unsupported instead of being guessed at.
const scriptWords = [
  ['தோசைகள்|தோசை|தோசை', 'dosa'],
  ['பிரியாணி|பிரியானி|பிரியாணி', 'biryani'],
  ['இட்லி|இட்லிகள்', 'idli'],
  ['வடை|வடைகள்', 'vada'],
  ['மசாலா', 'masala'],
  ['காரம் குறைவ|காரம் இல்லை|காரம் வேண்டாம்', 'mild'],
  ['அதிக காரம்|ரொம்ப காரம்|நன்றாக காரம்', 'extra spicy'],
  ['காரம்', 'spicy'],
  ['சிக்கன்|கோழி', 'chicken'],
  ['பனீர்', 'paneer'],
  ['மீன்', 'fish'],
  ['முட்டை', 'egg'],
  ['வேர்க்கடலை|கடலை', 'peanut'],
  ['பால்|பால் பொருட்கள்', 'dairy'],
  ['கோதுமை', 'gluten'],
  ['உணவு|சாப்பாடு|சாப்பிட', 'food'],
  ['விலை குறைவ|மலிவு', 'cheap'],
  ['விரைவு|வேகமாக', 'fast'],
  ['இல்லை|வேண்டாம்|தேவையில்லை', 'no'],
  ['டோசா|दोसा|डोसा', 'dosa'],
  ['बिरयानी|बिर्यानी|बिरयानी', 'biryani'],
  ['इडली|इडलि', 'idli'],
  ['मसाला', 'masala'],
  ['मसालेदार|तीखा|तीखी', 'spicy'],
  ['कम तीखा|कम मसालेदार', 'mild'],
  ['बहुत तीखा|बहुत मसालेदार', 'extra spicy'],
  ['चिकन', 'chicken'],
  ['पनीर', 'paneer'],
  ['मछली|मच्छली', 'fish'],
  ['अंडा|अण्डा', 'egg'],
  ['मूँगफली|मूंगफली', 'peanut'],
  ['दूध|डेयरी', 'dairy'],
  ['गेहूँ|गेहूं', 'gluten'],
  ['सोया', 'soy'],
  ['काजू|मेवा', 'tree_nut'],
  ['झींगा|केकड़ा', 'shellfish'],
  ['शाकाहारी', 'veg'],
  ['जैन', 'jain'],
  ['खाना|भोजन', 'food'],
  ['सस्ता|सस्ती', 'cheap'],
  ['जल्दी|तेज़|तेज', 'fast'],
  ['नहीं|नही', 'no'],
  ['कम', 'less'],
  ['अधिक|ज़्यादा|ज्यादा|बहुत', 'more'],
]
export const UNSUPPORTED_LANGUAGE = 'unsupported language'
const negative =
  /\b(?:v[ae]n+d?a+m|ill?a+ma+l?|illa+dha|koodathu|koodadhu|pan+ath(?:a|e|eenga)|pan+adh(?:a|e|eenga))\b/
const avoid = new RegExp(
  '\\b(tree nuts?|peanut butter|[a-z]+)\\s+' + negative.source,
  'g',
)

export function normalizeRequest(text) {
  let raw = text.trim().toLowerCase()
  for (const [pattern, replacement] of scriptWords) {
    raw = raw.replace(
      new RegExp('(?<![\\p{L}\\p{N}])(' + pattern + ')(?![\\p{L}\\p{N}])', 'u'),
      replacement,
    )
  }
  if (/[\p{Script=Tamil}\p{Script=Devanagari}]/u.test(raw))
    return UNSUPPORTED_LANGUAGE
  let t = raw
    .replace(
      /(?:^|[\s,!?])(?:bro+|brother|macha+n?|dude|genie|da)\b[,.!?]*/g,
      ' ',
    )
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\b(teekha|teekhi|tikha|masaledar)\b/g, 'spicy')
    .replace(/(\d+)\s*(?:rupay|rupaye|rupai|rupees|rs)?\s*ke (?:andar|neeche)/g, 'under $1')
    .replace(/\b(mujhe|kuch|dikhao|chahiye|khana|batao)\b/g, ' ')
    .replace(
      /\b(?:ka+ra+m|ka+ra+ma+|spicya?)\s+(?:kammi(?:ya(?:num|na)?)?|koraiva|kuraiva|illa+ma+l?|vendam)\b/g,
      'mild',
    )
    .replace(
      /\b(?:kammi(?:ya(?:num|na)?)?|koraiva|kuraiva)\s+(?:ka+ra+m|ka+ra+ma+|spicy)\b/g,
      'mild',
    )
    .replace(/\b(?:ka+ra+m(?:a+(?:na+)?)?|spicya+)\b/g, 'spicy')
    .replace(
      /\b(?:(?:no|without|avoid|exclude)\s+(?:any\s+|much\s+)?(?:spice|spicy|heat)|(?:spice|spicy)[ -]?free)\b/g,
      'mild',
    )
    .replace(/\b(?:(?:very|romba)\s+){2,}spicy\b/g, 'extra spicy')
    .replace(
      /\b(?:inn?um|even)\s+(?:konjam\s+)?(?:more\s+)?spicy\b|\b(?:spicier|more spicy|(?:very|romba)\s+spicy)\b/g,
      'extra spicy',
    )
    .replace(/\b(?:masla|masalaa|ma+sala+)\b/g, 'masala')
    .replace(/\b(?:dosaa+|dhosaa+|dhosa)\b/g, 'dosa')
    .replace(/\b(?:biriya+ni|briya+ni|biriyanii)\b/g, 'biryani')
    .replace(/\b(?:pavbaaji|pav\s+bhaaji|pav\s+bajji)\b/g, 'pav bhaji')
    .replace(/\b(?:idlii|idly)\b/g, 'idli')
    .replace(/\b(?:paneerr|panir)\b/g, 'paneer')
    .replace(
      /\b(?:(?:se+ki+ra+m|si+ki+ra+m|ve+ga+ma+|fast|quick)(?:\s+ah?)?\s+(?:vara+n+u+m|varave+num|delivery)|se+ki+ra+m|si+ki+ra+m|ve+ga+ma+)\b/g,
      'fast delivery',
    )
    .replace(
      /\b(?:cheapest|kammi(?:ya)? (?:vilai|price)(?:la)? irukkura|sabse sasta|sabse sasti)\b/g,
      'cheapest',
    )
    .replace(
      /\b(?:cheap|cheap[ae]r|affordable|low cost|kammi(?:ya)? (?:price|vilai)|sasta|sasti)\b/g,
      'cheap',
    )
    .replace(/\b(?:kam (?:teekha|tikha|masaledar)|kammi(?:ya)? ka+ra+m)\b/g, 'mild')
    .replace(/\b(?:teekha|tikha)\b/g, 'spicy')
    .replace(/\b(?:jaldi|jald|jaldii)\b/g, 'fast')
    .replace(/\b(?:khaana|khaanaa|khana)\b/g, 'food')
    .replace(/\b(?:logon? ke liye|ke liye)\b/g, 'for')
    .replace(/\b(?:kitne|kitni)\b/g, 'how many')
    .replace(
      /\b(?:cheap|fast|quick|spicy|mild|veg|delivery)\s+a+h+\b/g,
      (phrase) => phrase.split(' ')[0],
    )
    .replace(/\b(?:asaivam|asai[vw]a)\b/g, 'non-veg')
    .replace(/\b(?:saivam|sai[vw]a)\b/g, 'veg')
    .replace(/\b(?:rendu|irandu)\b/g, 'two')
    .replace(/\b(?:moonu|moondru)\b/g, 'three')
    .replace(/\boru\s+(?=(?:₹|rs\.?|inr|\d))/g, '')
    .replace(/\b(?:oru|onnu)\b/g, 'one')
    .replace(
      /\b(?:idhu(?:la|le)|ithu(?:la|le)|idha|itha|idhu|ithu|indha|andha)\b/g,
      'this',
    )
    .replace(/\b(?:dosai|dhosai)\b/g, 'dosa')
    .replace(/\b(?:biri?ya+ni|briya+ni)\b/g, 'biryani')
    .replace(/\bhyderabad biryani\b/g, 'hyderabadi biryani')
    .replace(ingredients, (_, word) => ingredientNames[word])
    .replace(
      /(\d+)\s*(?:min(?:ute)?s?|nimisham|nimidam|nimishath|nimidath)(?:thil|thula|ula|la|il|thu?k+kulla|uk+kulla|kull[aey]|[- ]?kulla)?\b/g,
      '$1 minutes',
    )
    .replace(
      /(?:₹\s*|(?:rs\.?|inr)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?k?)\s*(?:(?:rupees?|rs\.?|rooba|ruba|rupai|roobai)\s*)?(?:-?kku\s*|ku\s*)?(kull?[ae]|kul|kee(?:zh|l)a+)\b/g,
      (_, amount, bound) =>
        (/^kee/.test(bound) ? 'under ' : 'within ') + amount,
    )
    .replace(
      /^(?:en |ennoda )?order (?:enga|enge) (?:irukku|iruku|irukuthu)$/,
      'track my order',
    )
    .replace(
      /\b(?:enakku|enaku|naan|naanga|e[dt]ha+va[dt]hu|e[dt]ha+chum?|konjam|nalla|romba|sa+pida|sa+pda|irundha|irukka|iruka|venum|vendum|mattum|sollu(?:nga)?|ka+t+u(?:nga)?|ka+mi(?:nga)?|kudu(?:nga)?|kodu(?:nga)?|pan+u(?:nga)?|pannanum|thaanga|thanga|da|brother)\b/g,
      ' ',
    )
    .replace(/\b(?:inn?um|vera|edhavadhu|varanum|venuma)\b/g, ' ')
    .replace(/\b(?:sa+pa+du|sa+ppa+du|sa+pa+tu|sa+ppa+tu|unavu)\b/g, 'food')
    .replace(
      /\b(?:en|ennoda|enoda) (?:usual|vazhakkamaana|vazhakamana)(?: order)?\b/g,
      'my usual',
    )
    .replace(
      /\b(?:en|ennoda|enoda) (?:last|previous) order\b/g,
      'my last order',
    )
    .replace(
      /\b(?:pona thadava|last time) (?:vaanguna|vanguna|order panna|saapta)(?:thu|dhu)?\b/g,
      'my last order',
    )
    .replace(
      /\b(one|two|three) (?:aakku|aaku|aakkunga|aakunga)\b/g,
      'make it $1',
    )
    .replace(/\s+/g, ' ')
    .trim()
  // Postfix verbs are common in mixed Tamil/English. Keep negations and
  // exclusions intact so the shared safety checks still see the full request.
  if (
    !negative.test(t) &&
    !/\b(?:no|not|never|don't|don’t|without|avoid|exclude|instead|stop|cancel|remove)\b/.test(
      t,
    )
  ) {
    t = t
      .replace(/^(.+?)\s+add$/, 'add $1')
      .replace(/^add (?:the )?(first|second|third|fourth) one$/, 'add $1')
      .replace(/^add this (\d+)$/, 'add $1 this')
      .replace(/^add (.+?) (one|two|three)$/, (phrase, body, qty) =>
        /\b(?:first|second|third|fourth|[1-4])\b/.test(body)
          ? phrase
          : 'add ' + qty + ' ' + body,
      )
  }
  // Move postfix exclusions after the entire meal request so the existing
  // complete-list validator can reject unknown ingredients instead of losing them.
  const omit = []
  // A shared negative across multiple ingredients needs clarification.
  const list =
    /\b(?:peanuts?|milk|egg|dairy|soy|gluten|cashew|shellfish|nuts?)$/
  t = t
    .replace(avoid, (_, food, offset, source) => {
      const prefix = source.slice(0, offset).trim()
      if (
        /\b(?:and|or|mattum|matrum)$/.test(prefix) ||
        list.test(prefix.replace(/,$/, ''))
      )
        omit.push('unclear exclusions')
      if (food === 'peanut butter') omit.push('peanut', 'butter')
      else omit.push(food)
      return ' '
    })
    .replace(/\s+/g, ' ')
    .trim()
  if (
    negative.test(t) ||
    omit.some((word) => /^(?:order|add|place|confirm|book|cancel)$/.test(word))
  )
    return 'do not order'
  if (omit.length)
    t +=
      (/\b(?:without|avoid|no|exclude)\b/.test(t) ? ' and ' : ' without ') +
      omit.join(' and ')
  if (!t && /\be[dt]ha+(?:va[dt]hu|chum?)\b/i.test(text)) return 'suggest food'
  return t.trim()
}

const ordinals = ['first', 'second', 'third', 'fourth']
const numberWords = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
}
export function servingCount(word) {
  return numberWords[String(word).toLowerCase()] ?? Number(word)
}

// Clear-cart commands must not collide with single-dish removal.
export function clearCartRequest(text) {
  const t = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
  return /^(?:(?:please )?(?:(?:clear|empty|wipe|remove|delete) (?:(?:my|the|all|every) )*(?:cart|basket|selections?|order|items?)(?: (?:items?|selections?))?(?: from (?:my |the )?(?:cart|basket))?|(?:clear|wipe|remove|delete) (?:everything|all))+)$/.test(
    t,
  )
}

const offerAmount =
  '(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|\\d+)'
const offerPattern = new RegExp(
  '^(?:add|order|pick|choose|get me) (?:(?:' +
    offerAmount +
    ') (?:of )?(?:the )?)?(?:the )?(cheapest|(?:highest|top|best)[ -]?rated)(?: (?:one|option|dish|item|meal))?(?: (?:' +
    offerAmount +
    '))?$',
)

// "Add the highest rated" and "add the cheapest one" are relative add commands.
export function relativeOffer(text) {
  const match = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .match(offerPattern)
  if (!match) return null
  return {
    quantityWord: match[1] || match[3] || 'one',
    mode: match[2] === 'cheapest' ? 'cheapest' : 'highestRated',
  }
}

export function isTanglish(text) {
  return /\b(?:ka+ra+m(?:a+(?:na+)?)?|sa+p+a+[dt]u|pa+n+u(?:nga)?|sollu(?:nga)?|ka+t+u(?:nga)?|ve+n+d?u+m|e[dt]ha+(?:va[dt]hu|chum?)|se+ki+ra+m|si+ki+ra+m|inn?um|konjam|mattum|rendu|idhula|ithula|enak+u)\b|(?:\d|\s)(?:kull?[ae]|kee(?:zh|l)a+)\b/i.test(
    text,
  )
}

// "Add 2" selects card #2. "Add two of this" asks for two servings.
// Deliberately leave named dishes and requests with new limits to the planner.
export function selectionRequest(text, pending) {
  const amount =
    '(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|\\d+)'
  const choice = text.match(
    new RegExp(
      '^(?:(?:add|order) )?(?:(' +
        amount +
        ') (?:of )?)?(?:(?:this|the) )?(first|second|third|fourth|[1-4])(?: one)?$',
    ),
  )
  if (choice && (/^(?:add|order) /.test(text) || pending)) {
    const ordinal = choice[2]
    const position = choice[3] || (ordinals.includes(ordinal) ? ordinal : /^\d$/.test(ordinal) ? ordinal : null)
    if (!position) return null
    return {
      index: ordinals.includes(position)
        ? ordinals.indexOf(position)
        : Number(position) - 1,
      servings: choice[1] ? servingCount(choice[1]) : pending,
    }
  }
  const relative = text.match(
    new RegExp(
      '^add (?:(' + amount + ')(?: of)? )?(?:this|that|it)(?: one| dish| item)?$',
    ),
  )
  if (relative) return { servings: relative[1] ? servingCount(relative[1]) : 1 }
  const quantity = text.match(new RegExp('^add (' + amount + ')$'))
  if (quantity) return { servings: servingCount(quantity[1]) }
  return null
}

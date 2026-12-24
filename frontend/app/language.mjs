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
const negative =
  /\b(?:v[ae]n+d?a+m|ill?a+ma+l?|illa+dha|koodathu|koodadhu|pan+ath(?:a|e|eenga)|pan+adh(?:a|e|eenga))\b/
const avoid = new RegExp(
  '\\b(tree nuts?|peanut butter|[a-z]+)\\s+' + negative.source,
  'g',
)

export function normalizeRequest(text) {
  let t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/\b(teekha|teekhi|tikha|masaledar)\b/g, 'spicy')
    .replace(/(\d+)\s*(?:rupaye|rupees|rs)?\s*ke (?:andar|neeche)/g, 'under $1')
    .replace(/\b(mujhe|kuch|dikhao|chahiye|khana|batao)\b/g, ' ')
    .replace(
      /\b(?:ka+ra+m|ka+ra+ma+|spicya?)\s+(?:kammi(?:ya)?|koraiva|kuraiva|illa+ma+l?|vendam)\b/g,
      'mild',
    )
    .replace(
      /\b(?:kammi(?:ya)?|koraiva|kuraiva)\s+(?:ka+ra+m|ka+ra+ma+|spicy)\b/g,
      'mild',
    )
    .replace(/\b(?:ka+ra+m(?:a+|ana)?|kaaramaana|spicya)\b/g, 'spicy')
    .replace(/\b(?:asaivam|asai[vw]a)\b/g, 'non-veg')
    .replace(/\b(?:saivam|sai[vw]a)\b/g, 'veg')
    .replace(/\b(?:rendu|irandu)\b/g, 'two')
    .replace(/\b(?:moonu|moondru)\b/g, 'three')
    .replace(/\b(?:oru|onnu)\b/g, 'one')
    .replace(/\b(?:dosai|dhosai)\b/g, 'dosa')
    .replace(/\b(?:biriyani|briyani)\b/g, 'biryani')
    .replace(/\bhyderabad biryani\b/g, 'hyderabadi biryani')
    .replace(ingredients, (_, word) => ingredientNames[word])
    .replace(
      /(\d+)\s*(?:min(?:ute)?s?|nimisham|nimidam|nimishath|nimidath)(?:thil|thula|ula|la|il|thu?k+kulla|uk+kulla|kull[aey]|[- ]?kulla)?\b/g,
      '$1 minutes',
    )
    .replace(
      /(?:₹\s*|(?:rs\.?|inr)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?k?)\s*(?:(?:rupees?|rs\.?|rooba|ruba|rupai|roobai)\s*)?(?:-?kku\s*|ku\s*)?(kulla|kulle|kul|keezha|keela)\b/g,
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
    .replace(/\b(spicy|mild|veg) ah\b/g, '$1')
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
      /\b(?:first|second|third|fourth)(?: one)? add\b/g,
      (s) => 'add ' + s.split(' ')[0],
    )
    .replace(
      /\b(one|two|three) (?:aakku|aaku|aakkunga|aakunga)\b/g,
      'make it $1',
    )
    .replace(/\s+/g, ' ')
    .trim()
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

// Anti link: deteksi dan hapus link di teks pesan donasi.
// Mencakup http/https/ftp, www., alamat IP, email, dan domain dengan TLD umum atau kode negara
// (contoh: .com .id .net .xyz .me .io ...), termasuk bentuk "google dot com", "google(.)com", "google . com".
const GTLD = ('com net org info biz xyz online site store shop app dev io ai co me tv cc ws link live top club vip fun icu cloud tech page website space pro mobi name edu gov mil int asia blog wiki news art gg to ly gl gd sh is im la ms nu one world today life cool email agency studio media network digital game games gift group guru help host zone work works wtf lol mom ninja rocks social solutions support systems team technology tools click download stream movie video porn sex xxx adult bet casino poker win bid cam chat date love dating review reviews run fit fitness health money cash loan loans finance bank bitcoin crypto btc eth nft web webcam trade market sale deals discount promo shopping buzz plus pw tk ml ga cf gq').split(' ');
const CCTLD = ('ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw').split(' ');
const TLD = [...new Set([...GTLD, ...CCTLD])].sort((a, b) => b.length - a.length).join('|');

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const LINK_RE = new RegExp(
  '(^|[^a-z0-9._-])(' +
    '(?:(?:https?|ftp|rtsp)://|www\\.)\\S+' +
    '|(?:' + OCTET + '\\.){3}' + OCTET + '(?::\\d+)?(?:/\\S*)?' +
    '|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:' + TLD + ')(?![a-z0-9-])(?::\\d+)?(?:/\\S*)?' +
    '|(?:[a-z0-9-]+\\.)+[a-z]{2,}/\\S*' +
  ')',
  'gi'
);

// samakan bentuk penulisan yang biasa dipakai untuk menyamarkan link
const normalize = (text) => String(text ?? '')
  .normalize('NFKC')
  .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
  .replace(/[\u3002\uFF0E\uFF61\uFE52]/g, '.')
  .replace(/\s*[(\[{<]\s*\.\s*[)\]}>]\s*/g, '.')
  .replace(/\s*[(\[{<]\s*(?:dot|titik)\s*[)\]}>]\s*/gi, '.')
  .replace(/(\w)\s+dot\s+(?=[a-z]{2,}\b)/gi, '$1.')
  .replace(/(\w)\s+\.\s+(?=\w)/g, '$1.');

const containsLink = (text) => !!text && normalize(text).search(LINK_RE) !== -1;

// Kalau tidak ada link, teks dikembalikan apa adanya.
const stripLinks = (text, replacement = '') => {
  if (!text || !containsLink(text)) return text;
  return normalize(text)
    .replace(LINK_RE, (_, pre) => pre + replacement)
    .replace(/\s{2,}/g, ' ')
    .trim();
};

module.exports = { containsLink, stripLinks };
// Point d'accès pour Claude (Model Context Protocol). Sans état : chaque demande porte tout ce qu'il faut.
// Deux générations du protocole sont comprises : avec « initialize » (2025) et sans (2026-07-28).
import { clean as cleanGym, parse as parseGym, line as gymLine } from '../public/lib/gym.js';
import { Fail, json, limit, local, now } from './util.js';
import { bearer } from './oauth.js';
import { load, loadAs, commentBody, saveComment, checkPlan, saveDraft, planMeta, levelsOf } from './claude.js';
import { notify } from './push.js';
import { pending, reply, done } from './coach.js';
import { keep } from './avis.js';
import * as co from './coaching.js';
import { link } from './watch.js';
import * as X from '../public/lib/context.js';
import { addDays, monday, diffDays, predict, vdot, GOALS } from '../public/lib/plan.js';
import { every, size } from '../public/lib/cross.js';
import { coachText } from '../public/lib/coach.js';
import { build, sportOf, PROMPT } from '../public/lib/import.js';
const OLD = ['2025-11-25', '2025-06-18', '2025-03-26'],
  NEW = '2026-07-28',
  META = 'io.modelcontextprotocol/',
  INFO = { name: 'foulee', title: 'Foulée', version: '3.6.0' };
const ABOUT = `Foulée est le carnet d'entraînement de la personne, en course à pied, vélo et natation : son plan, ses sorties, sa forme. Tu y joues le rôle de son entraîneur.
Quand une tâche te réveille pour le coach : appelle demandes_du_coach, puis réponds à chaque demande avec l'outil indiqué.
Pour commenter les séances : appelle seances_a_commenter, puis commenter_seance une fois par séance reçue, puis commenter_semaine si un bilan est demandé. Les commentaires s'affichent dans l'appli.
Pour changer une séance à venir, utilise proposer_modification : la personne accepte ou refuse dans l'appli.
Si la personne entraîne quelqu'un dans Foulée, mes_athletes donne ses athlètes. Passe alors athlete aux outils qui le demandent, et ne mélange jamais les données de deux personnes.
Pour créer un plan entier : appelle voir_forme, pose au plus deux ou trois questions s'il te manque l'essentiel, puis dépose le plan avec creer_plan. La personne le relit et l'accepte dans l'appli.
${X.GUIDE}`;

const DATE = { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\d$', description: 'Date AAAA-MM-JJ' };
const body = {
  resume: { type: 'string', maxLength: 200, description: 'L’essentiel en une phrase de 20 mots au plus, affichée sur l’accueil' },
  commentaire: { type: 'string', maxLength: 2500, description: 'Le commentaire, 3 à 6 phrases en texte simple, sans titre ni liste' },
  conseil: { type: 'string', maxLength: 500, description: 'Une action concrète pour la suite, en une ou deux phrases' },
};
const ATHLETE = {
  type: 'string',
  maxLength: 80,
  description:
    'Seulement si la personne est coach : nom de l’athlète concerné, tel que donné par mes_athletes ou par la demande. Sans lui, l’outil concerne la personne elle-même.',
};
const tool = (name, title, description, properties, required, write) => ({
  name,
  title,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: { title, readOnlyHint: !write, destructiveHint: false, idempotentHint: write !== 'add', openWorldHint: false },
});
const TOOLS = [
  tool(
    'demandes_du_coach',
    'Demandes en attente',
    'Renvoie ce que la personne attend de toi dans Foulée : ses messages au coach, les séances et semaines à commenter, un plan à écrire, avec toutes les données utiles. Dis ensuite ta réponse avec l’outil indiqué pour chaque demande.',
    {},
    [],
  ),
  tool(
    'repondre',
    'Répondre dans la discussion',
    'Envoie ta réponse au message de la personne, dans la discussion avec le coach de Foulée. C’est la seule façon qu’elle la voie.',
    {
      demande: { type: 'integer', description: 'Numéro de la demande, donné par demandes_du_coach' },
      texte: { type: 'string', maxLength: 4000, description: 'Ta réponse, en texte simple, le plus souvent deux à cinq phrases' },
    },
    ['demande', 'texte'],
    true,
  ),
  tool(
    'avis_membre',
    'Avis pour un membre',
    'Dépose un avis sur la séance ou la semaine d’une autre personne du groupe, seulement pour une demande de ce type reçue par demandes_du_coach. L’avis est relu avant de lui être envoyé.',
    {
      demande: { type: 'integer', description: 'Numéro de la demande, donné par demandes_du_coach' },
      prenom: { type: 'string', maxLength: 60, description: 'Prénom de la personne concernée, exactement comme dans la demande' },
      ...body,
    },
    ['demande', 'prenom', 'resume', 'commentaire'],
    true,
  ),
  tool(
    'mes_athletes',
    'Voir ses athlètes',
    'Si la personne est coach dans Foulée, renvoie les athlètes qui ont accepté que Claude lise leurs données, et ce qu’elle peut faire pour chacun.',
    {},
    [],
  ),
  tool(
    'seances_a_commenter',
    'Séances à commenter',
    'Renvoie les séances faites récemment (course, vélo, natation) et pas encore commentées, avec le prévu, le réalisé, les tours, la météo, la forme et le contexte du plan. Récupère d’abord les nouvelles sorties depuis COROS. À appeler quand la personne demande de commenter ses séances. Enregistre ensuite chaque commentaire avec commenter_seance.',
    { jours: { type: 'integer', minimum: 1, maximum: 30, description: 'Remonter jusqu’à ce nombre de jours, 10 par défaut' } },
    [],
  ),
  tool(
    'voir_seance',
    'Voir une séance',
    'Renvoie le dossier complet d’une journée : séance prévue, sortie réalisée, tours, répétitions, météo, ressenti, et le commentaire déjà enregistré s’il existe.',
    { date: DATE, athlete: ATHLETE },
    ['date'],
  ),
  tool(
    'voir_forme',
    'Voir la forme',
    'Renvoie la forme actuelle : niveau, records, prévisions de course, volumes des 8 dernières semaines, répartition des intensités, sommeil et variabilité cardiaque.',
    { athlete: ATHLETE },
    [],
  ),
  tool(
    'voir_plan',
    'Voir le plan',
    'Renvoie les séances prévues entre deux dates, 14 prochains jours par défaut, 120 jours au plus.',
    { du: DATE, au: DATE, athlete: ATHLETE },
    [],
  ),
  tool(
    'commenter_seance',
    'Commenter une séance',
    'Enregistre ton commentaire d’une séance courue dans Foulée. Remplace le commentaire précédent de cette séance s’il y en a un.',
    { date: { ...DATE, description: 'Date de la séance, telle que donnée par seances_a_commenter ou voir_seance' }, ...body },
    ['date', 'resume', 'commentaire'],
    true,
  ),
  tool(
    'commenter_semaine',
    'Écrire le bilan de semaine',
    'Enregistre ton bilan d’une semaine d’entraînement dans Foulée. Remplace le bilan précédent de cette semaine s’il y en a un.',
    { lundi: { ...DATE, description: 'Lundi de la semaine, AAAA-MM-JJ' }, ...body },
    ['lundi', 'resume', 'commentaire'],
    true,
  ),
  tool(
    'proposer_modification',
    'Proposer une modification du plan',
    'Propose un changement pour une séance d’aujourd’hui ou à venir. Rien ne change tant que la personne n’a pas accepté dans l’appli. Utilise-le quand la forme, une douleur ou une séance manquée justifie d’adapter le plan, ou quand la personne te le demande.',
    {
      date: { ...DATE, description: 'Jour de la séance à changer, ou jour libre à remplir' },
      action: {
        type: 'string',
        enum: ['remplacer', 'ajouter', 'repos', 'deplacer'],
        description:
          'remplacer : nouvelle séance à la place de celle prévue. ajouter : une séance de plus ce jour-là, course, vélo ou natation, en gardant celles prévues. repos : annuler la séance. deplacer : la mettre un autre jour (échange si le jour est pris)',
      },
      raison: { type: 'string', maxLength: 400, description: 'Pourquoi, en une ou deux phrases adressées à la personne' },
      seance: { type: 'string', maxLength: 120, description: 'Titre de la séance à changer, si plusieurs sont prévues ce jour-là' },
      titre: { type: 'string', maxLength: 100, description: 'Pour remplacer ou ajouter : titre court de la séance' },
      etapes: {
        type: 'string',
        maxLength: 1000,
        description:
          'Pour remplacer ou ajouter : étapes séparées par « + ». Exemples : « 10 km facile à 4:35-5:00 » ; « 3 km échauffement + 5 x 1000 m à 3:30 récup 90 s + 2 km retour au calme ». Allures en min:s par km. Pour du vélo ou de la natation, commence le titre par « Vélo : », « Home trainer : » ou « Natation : » et écris « 15 min échauffement + 3 x 10 min à 95-100 % récup 5 min » (% de FTP) ou « 8 x 100 m à 1:45 récup 15 s » (min:s aux 100 m).',
      },
      nouvelle_date: { ...DATE, description: 'Pour déplacer : nouveau jour' },
      athlete: ATHLETE,
    },
    ['date', 'action', 'raison'],
    'add',
  ),
  tool(
    'proposer_renfo',
    'Proposer une séance de renforcement',
    'Propose une séance de renforcement musculaire, de gainage ou de mobilité pour aujourd’hui ou un jour à venir. La personne l’accepte ou la refuse dans l’appli. Place-la loin d’une séance dure ou de la sortie longue, et reste simple si elle débute. Jamais pour travailler une zone douloureuse.',
    {
      date: DATE,
      titre: { type: 'string', maxLength: 80, description: 'Titre court, par exemple « Gainage et hanches »' },
      exercices: {
        type: 'string',
        maxLength: 4000,
        description:
          'Un exercice par ligne : « Squat 3 x 12 à 20 kg, repos 1 min » ; « Planche 3 x 45 s, repos 30 s » ; « Fente arrière 3 x 10 par côté, repos 60 s »',
      },
      raison: { type: 'string', maxLength: 300, description: 'À quoi sert cette séance, en une phrase adressée à la personne' },
      athlete: ATHLETE,
    },
    ['date', 'titre', 'exercices', 'raison'],
    'add',
  ),
  tool(
    'creer_plan',
    'Créer un plan d’entraînement',
    `Dépose un plan complet dans Foulée, quand la personne demande un nouveau plan. Il reste un brouillon : la personne le relit et choisit de l’utiliser dans l’appli, son plan actuel ne change pas. Un nouveau dépôt remplace le brouillon précédent. Appelle d’abord voir_forme pour partir de son vrai niveau.
${X.PLAN_RULES}`,
    {
      nom: { type: 'string', maxLength: 60, description: 'Nom court du plan, par exemple « 10 km de Lyon »' },
      objectif: {
        type: 'string',
        enum: Object.keys(GOALS),
        description: 'forme et velo : sans course. cyclo : cyclosportive. triS, triM, triL, triXL : triathlons',
      },
      date_course: { ...DATE, description: 'Date de la course, si elle existe' },
      temps_vise: { type: 'string', maxLength: 10, description: 'Temps visé, h:mm:ss ou mm:ss, si la personne en a un' },
      explication: { type: 'string', maxLength: 900, description: 'La logique du plan et ses limites, deux à quatre phrases en tutoyant' },
      seances: { type: 'string', maxLength: 40000, description: PROMPT },
      athlete: ATHLETE,
    },
    ['nom', 'objectif', 'explication', 'seances'],
    true,
  ),
];

/* Pendant un avis pour un membre, un commentaire à la même date viserait la mauvaise personne : on l'arrête. */
async function mine(env, u, k) {
  const r = await env.DB.prepare(
    `SELECT id FROM asks WHERE user_id=?1 AND kind='member' AND taken>?2 AND k LIKE ?3 AND NOT EXISTS(SELECT 1 FROM asks WHERE user_id=?1 AND kind IN ('comment','week') AND k=?4)`,
  )
    .bind(u.id, now() - 900, '%|' + k, k.slice(2))
    .first();
  if (r) throw new Fail(400, `La demande ${r.id} concerne une autre personne. Utilise avis_membre, pas cet outil.`);
}
/* De qui parle-t-on ? Sans « athlete », la personne elle-même. Rend de quoi lire, et le lien de coaching s'il y en a un. */
async function whose(env, u, a, need) {
  const n = String(a.athlete || '').trim();
  if (!n) {
    // Pendant une demande sur un athlète, un oubli viserait la mauvaise personne : on l'arrête.
    const q = await env.DB.prepare('SELECT id, kind FROM asks WHERE user_id=? AND taken>? ORDER BY taken DESC, id DESC LIMIT 1')
      .bind(u.id, now() - 900)
      .first();
    if (q?.kind === 'ath') throw new Fail(400, `La demande ${q.id} concerne un athlète : passe son nom dans athlete.`);
    return { x: u, load: d => load(env, u, d), r: null };
  }
  const L = await co.mine(env, u.id),
    f = L.filter(x => x.label.toLowerCase() === n.toLowerCase());
  if (f.length !== 1)
    throw new Fail(
      400,
      L.length
        ? `Athlète inconnu. Choisis parmi : ${L.map(x => x.label).join(', ')}.`
        : 'Aucun athlète ne partage ses données avec Claude.',
    );
  const r = await co.link(env, u.id, f[0].id, 'claude');
  if (need && !r.rights[need])
    throw new Fail(403, `${r.x.name} n’a pas donné le droit de modifier son plan : conseille, sans rien proposer.`);
  return { x: r.x, load: d => loadAs(env, u, r, d), r, label: f[0].label };
}
const day = (v, what = 'date') => {
  if (!/^\d{4}-\d\d-\d\d$/.test(v || '') || Number.isNaN(Date.parse(v)))
    throw new Fail(400, `${what} : écris la date sous la forme AAAA-MM-JJ.`);
  return v;
};
const shown = c =>
  `Commentaire enregistré le ${new Date(c.created * 1000).toISOString().slice(0, 10)} : ${c.body.resume} ${c.body.texte} ${c.body.conseil}`.trim();
/* Va chercher les nouvelles sorties avant de répondre, pour que la personne n'ait pas à ouvrir l'appli. */
async function refresh(env, u, today) {
  const c = await link(env, u.id);
  if (!c?.full || c.error === 'reconnect') return '';
  try {
    if (now() - c.synced > 600) await c.mod.poll(env, u, today, now() - c.synced > 6 * 3600);
    for (let i = 0; i < 3 && (await c.mod.lapsStep(env, u, today, true)).more; i++);
    return '';
  } catch (e) {
    return `Les dernières sorties n'ont pas pu être récupérées depuis ${c.brand} (${e.message}). Il en manque peut-être.`;
  }
}
const run = {
  async mes_athletes({ env, u }) {
    const L = await co.mine(env, u.id);
    return L.length
      ? `Athlètes de ${u.name} :\n${L.map(a => `- ${a.label} : ${a.rights.edit ? 'tu peux proposer des changements de plan, que ' + u.name + ' applique ou non' : 'lecture seule'}${a.rights.forme ? '' : ', sommeil et VFC non partagés'}${a.rights.ressenti ? '' : ', ressenti non partagé'}`).join('\n')}\nPasse ce nom dans athlete.`
      : `${u.name} n’entraîne personne dans Foulée, ou ses athlètes n’ont pas accepté que Claude lise leurs données.`;
  },
  async demandes_du_coach({ env, u }) {
    const warn = await refresh(env, u, local(JSON.parse(u.profile).tz).date),
      t = await pending(env, u);
    return warn ? `${warn}\n\n${t}` : t;
  },
  async repondre({ env, u, a, wait }) {
    const r = await reply(env, u, a.demande, a.texte);
    if (r.away)
      wait(
        notify(env, u.id, 'claude', {
          title: 'Ton coach t’a répondu',
          body: (r.of ? `${r.of.name} : ` : '') + r.say.slice(0, 160),
          url: r.of ? '/#athlete=' + r.of.id : r.day ? '/#seance/' + r.day : '/#coach',
          tag: 'coach-chat',
        }),
      );
    return 'Réponse envoyée.';
  },
  async avis_membre({ env, u, a, wait }) {
    const { name, b } = await keep(env, u, a);
    wait(
      notify(env, u.id, 'claude', {
        title: `L’avis pour ${name} est prêt`,
        body: 'Relis-le, puis envoie-le. ' + b.resume,
        url: '/#jour',
        tag: 'avis',
      }),
    );
    return `Avis pour ${name} enregistré. ${u.name} le relira avant l'envoi.`;
  },
  async seances_a_commenter({ env, u, a }) {
    const today = local(JSON.parse(u.profile).tz).date,
      warn = await refresh(env, u, today),
      { S, D } = await load(env, u),
      L = X.pending(S, D, today, Math.min(30, Math.max(1, a.jours | 0 || 10))),
      now4 = L.slice(-4),
      m = X.pendingWeek(S, today),
      last = S.comments
        .slice(0, 4)
        .map(
          c =>
            `- ${c.k.slice(2)}${/^s/i.test(c.k) ? ' (bilan de semaine)' : ''}${c.src === 'proche' ? ` (écrit par ${c.body.de})` : ''} : ${c.body.resume}${c.body.conseil ? ` Conseil : ${c.body.conseil}` : ''}`,
        );
    const out = [];
    if (warn) out.push(warn);
    out.push(
      now4.length
        ? `${L.length} séance(s) à commenter${L.length > 4 ? `, voici les ${now4.length} plus récentes ; rappelle cet outil ensuite pour les autres` : ''}. Appelle commenter_seance pour chacune, avec la date indiquée.`
        : 'Aucune séance à commenter : tout est à jour.',
      ...now4.map(d => X.dossier(S, D, d, today)),
    );
    if (m) out.push(`Le bilan de la semaine du ${m} n'est pas encore écrit : écris-le avec commenter_semaine.`, X.weekText(S, D, m, today));
    if (now4.length || m)
      out.push(
        '## Contexte',
        X.formText(S, D, today),
        coachText(S, D, today),
        '## Prochaines séances',
        X.planText(S, D, today, addDays(today, 7)),
        ...(last.length ? ['## Tes derniers commentaires', ...last] : []),
        X.GUIDE,
      );
    return out.join('\n\n');
  },
  async voir_seance({ env, u, a }) {
    const d = day(a.date),
      { S, D, today } = await (await whose(env, u, a)).load(400),
      c = S.comments.find(c => c.k === X.commentKey(S, D, d));
    return X.dossier(S, D, d, today) + (c ? '\n\n' + shown(c) : '');
  },
  async voir_forme({ env, u, a }) {
    const { S, D, today } = await (await whose(env, u, a)).load(200);
    return [X.formText(S, D, today), coachText(S, D, today)].filter(Boolean).join('\n\n');
  },
  async voir_plan({ env, u, a }) {
    const { S, D, today } = await (await whose(env, u, a)).load(60),
      from = a.du ? day(a.du, 'du') : today,
      to = a.au ? day(a.au, 'au') : addDays(from, 13);
    if (diffDays(from, to) < 0 || diffDays(from, to) > 120) throw new Fail(400, 'Choisis une période de 120 jours au plus.');
    return `Nous sommes le ${today}. ${D.plan ? `Plan actif : « ${D.plan.name} ».` : 'Aucun plan actif.'}\n${X.planText(S, D, from, to)}`;
  },
  async commenter_seance({ env, u, a, wait }) {
    const d = day(a.date),
      b = commentBody(a),
      { S, D } = await load(env, u, 60),
      x = X.dayOf(S, D, d);
    if (!x.act && !X.did(S, x.date))
      throw new Fail(400, `Aucune sortie n'est enregistrée pour le ${d}. Vérifie la date avec seances_a_commenter.`);
    await mine(env, u, 'j:' + x.date);
    const fresh = !S.comments.some(c => c.k === 'j:' + x.date);
    await saveComment(env, u.id, 'j:' + x.date, b, 'claude');
    await done(env, u.id, 'comment', x.date, d);
    if (fresh)
      wait(
        notify(env, u.id, 'claude', {
          title: 'Claude a commenté ta séance',
          body: b.resume,
          url: '/#seance/' + (x.w?.date || x.date),
          tag: 'claude',
        }),
      );
    return `Commentaire enregistré pour le ${x.date}. Il est visible dans Foulée.`;
  },
  async commenter_semaine({ env, u, a, wait }) {
    const m = day(a.lundi, 'lundi');
    if (monday(m) !== m) throw new Fail(400, `Le ${m} n'est pas un lundi. Le lundi de cette semaine est le ${monday(m)}.`);
    const b = commentBody(a),
      { S } = await load(env, u, 60);
    if (!X.active(S, m)) throw new Fail(400, 'Aucune sortie enregistrée cette semaine-là.');
    await mine(env, u, 's:' + m);
    const fresh = !S.comments.some(c => c.k === 's:' + m);
    await saveComment(env, u.id, 's:' + m, b, 'claude');
    await done(env, u.id, 'week', m);
    if (fresh)
      wait(notify(env, u.id, 'claude', { title: 'Ton bilan de semaine est prêt', body: b.resume, url: '/#semaine/' + m, tag: 'claude' }));
    return `Bilan enregistré pour la semaine du ${m}.`;
  },
  async creer_plan({ env, u, a, wait }) {
    const o = await whose(env, u, a, 'edit'),
      { S, D, today } = await o.load(60),
      tv = String(a.temps_vise || '')
        .split(':')
        .map(Number),
      target = a.temps_vise && tv.length >= 2 && tv.every(x => x >= 0) ? tv.reduce((t, x) => t * 60 + x, 0) : null,
      raceDate = a.date_course ? day(a.date_course, 'date_course') : null,
      seances = String(a.seances || '').trim();
    if (a.temps_vise && !target) throw new Fail(400, 'temps_vise : écris 45:00 ou 1:45:00.');
    if (!seances || seances.length > 40000) throw new Fail(400, 'seances : écris une séance par ligne, 40 000 caractères au plus.');
    let c;
    try {
      c = checkPlan(S, D, today, seances, { raceDate });
    } catch (e) {
      throw e instanceof Fail ? e : new Fail(400, e.message);
    }
    if (c.bad.length)
      throw new Fail(
        400,
        `Rien n'est enregistré : ${c.bad.length} passage(s) non compris. Corrige-les, puis renvoie le plan entier.\n${c.bad
          .slice(0, 12)
          .map(x => '- ' + x)
          .join('\n')}`,
      );
    const meta = planMeta({ name: a.nom, goal: a.objectif, raceDate, target, note: a.explication });
    const draft = { ...meta, text: seances, n: c.n, from: c.from, to: c.to, warn: c.warn };
    if (o.r) {
      await env.DB.prepare('UPDATE coaching SET draft=? WHERE coach=? AND athlete=?')
        .bind(JSON.stringify({ ...draft, created: now() }), u.id, o.x.id)
        .run();
      await done(env, u.id, 'ath', `${o.x.id}|plan|`);
    } else {
      await saveDraft(env, u.id, draft);
      await done(env, u.id, 'plan');
    }
    wait(
      notify(env, u.id, 'claude', {
        title: o.r ? `Claude a écrit un plan pour ${o.x.name}` : 'Claude t’a écrit un plan',
        body: `${meta.name} : ${c.n} séances. Relis-le avant de l’utiliser.`,
        url: o.r ? '/#athlete=' + o.x.id : '/#plan',
        tag: 'claude',
      }),
    );
    return `Plan déposé : ${c.n} séances, du ${c.from} au ${c.to}. Volumes par semaine : ${c.weeks.some(w => w.h) ? c.weeks.map(w => String(w.h).replace('.', ',')).join(' ; ') + ' heures' : c.weeks.map(w => w.km).join(', ') + ' km'}.${c.warn.length ? `\nÀ vérifier, et à corriger en renvoyant le plan si ce n'est pas voulu :\n${c.warn.map(x => '- ' + x).join('\n')}` : ''}\nDis à la personne d'ouvrir Foulée, ${o.r ? `chez ${o.x.name}` : 'page Plan'}, pour le relire et l'utiliser. Le plan actuel n'a pas changé.`;
  },
  async proposer_renfo({ env, u, a, wait }) {
    const d = day(a.date),
      o = await whose(env, u, a, 'edit'),
      { today } = await o.load(1),
      raison = String(a.raison || '')
        .trim()
        .slice(0, 400);
    if (d < today) throw new Fail(400, 'Choisis aujourd’hui ou un jour à venir.');
    if (!raison) throw new Fail(400, 'Explique à quoi sert cette séance.');
    const r = parseGym(String(a.exercices || '').slice(0, 4000));
    if (r.bad.length) throw new Fail(400, `Exercices non compris : ${r.bad.slice(0, 4).join(' ; ')}`);
    let g;
    try {
      g = cleanGym({ title: a.titre, items: r.items, why: raison });
    } catch (e) {
      throw new Fail(400, e.message);
    }
    await env.DB.prepare(`INSERT INTO proposals VALUES(?,?,?,?,'new',?)`)
      .bind(
        crypto.randomUUID(),
        o.x.id,
        d,
        JSON.stringify({ action: 'renfo', raison, avant: null, apres: g, ...(o.r ? { par: u.id } : {}) }),
        now(),
      )
      .run();
    wait(
      notify(env, u.id, 'claude', {
        title: 'Claude propose une séance de renfo',
        body: `${o.r ? o.x.name + ' : ' : ''}${g.title}, ${g.min} min`,
        url: o.r ? '/#athlete=' + o.x.id : '/#jour',
        tag: 'proposition',
      }),
    );
    return `Proposition enregistrée : ${g.title}, environ ${g.min} min. ${g.items.map(gymLine).join(' ; ')}. ${o.r ? u.name : 'La personne'} doit l'accepter dans Foulée.`;
  },
  async proposer_modification({ env, u, a, wait }) {
    const d = day(a.date),
      o = await whose(env, u, a, 'edit'),
      { S, D, today } = await o.load(60);
    if (!D.plan) throw new Fail(400, "La personne n'a pas de plan actif.");
    if (d < today) throw new Fail(400, 'Cette séance est passée : seules les séances d’aujourd’hui ou à venir peuvent changer.');
    const raison = String(a.raison || '')
      .trim()
      .slice(0, 400);
    if (!raison) throw new Fail(400, 'Explique la raison du changement.');
    const W = every(S).filter(x => x.date === d && !D.M[x.id]),
      nm = String(a.seance || '')
        .trim()
        .toLowerCase(),
      add = a.action === 'ajouter',
      w = add ? null : nm ? W.find(x => x.title.toLowerCase() === nm) || W.find(x => x.title.toLowerCase().includes(nm)) : W[0];
    if (!add && W.length > 1 && !(nm && w))
      throw new Fail(400, `Plusieurs séances le ${d}. Précise seance : ${W.map(x => `« ${x.title} »`).join(' ou ')}.`);
    const p = { action: a.action, raison, avant: w ? { id: w.id, title: w.title, km: w.km } : null, ...(o.r ? { par: u.id } : {}) };
    // Une séance garde son sport quand le nouveau titre ne le dit pas.
    const prefix =
      w?.sport && !sportOf(a.titre, a.etapes) && !/course|footing/i.test(a.titre || '')
        ? w.sport === 'natation'
          ? 'Natation : '
          : w.ht
            ? 'Home trainer : '
            : 'Vélo : '
        : '';
    if (a.action === 'remplacer' || add) {
      const best = D.best,
        r = build(
          d,
          prefix + String(a.titre || '').trim(),
          String(a.etapes || ''),
          {
            today,
            ePace: D.ctx.ePace,
            paces: D.paces,
            semi: best ? predict(vdot(best.m, best.sec), 21097.5) / 21.0975 : null,
            race: D.plan.race,
            raceDate: D.plan.raceDate,
            ...levelsOf(D.ctx),
          },
          w?.kind === 'C' ? 'C' : null,
        );
      if (!r.w) throw new Fail(400, 'Étapes non comprises. Suis le format des exemples, avec des distances ou des durées.');
      if (r.bad.length) throw new Fail(400, `Étapes non comprises : ${r.bad.slice(0, 3).join(' ; ')}`);
      p.apres = { ...r.w, why: raison };
    } else if (a.action === 'repos' || a.action === 'deplacer') {
      if (!w) throw new Fail(400, `Aucune séance n'est prévue le ${d}.`);
      if (a.action === 'deplacer') {
        p.vers = day(a.nouvelle_date, 'nouvelle_date');
        if (p.vers < today || p.vers === d) throw new Fail(400, 'Choisis un autre jour, à venir.');
      }
    } else throw new Fail(400, 'action : remplacer, ajouter, repos ou deplacer.');
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE proposals SET status='old' WHERE user_id=?1 AND date=?2 AND status='new' AND COALESCE(json_extract(data,'$.avant.id'),'')=?3 AND json_extract(data,'$.action')<>'renfo' AND COALESCE(json_extract(data,'$.par'),'')=?4`,
      ).bind(o.x.id, d, w?.id || '', o.r ? u.id : ''),
      env.DB.prepare(`INSERT INTO proposals VALUES(?,?,?,?,'new',?)`).bind(crypto.randomUUID(), o.x.id, d, JSON.stringify(p), now()),
    ]);
    wait(
      notify(env, u.id, 'claude', {
        title: o.r ? `Claude propose un changement pour ${o.x.name}` : 'Claude propose un changement',
        body: raison,
        url: o.r ? '/#athlete=' + o.x.id : '/#jour',
        tag: 'proposition',
      }),
    );
    return `Proposition enregistrée${p.apres ? ` : ${p.apres.title}, ${size(p.apres)} (${X.linesOf(p.apres, D.ctx).join(' ; ')})` : ''}. ${o.r ? u.name : 'La personne'} doit l'accepter dans Foulée pour qu'elle s'applique.`;
  },
};

const oops = (id, code, message, status = 200, data) =>
  json({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } }, status);
const unb = s => {
  const m = /^=\?base64\?(.*)\?=$/.exec(s || '');
  try {
    return m ? new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0))) : s;
  } catch {
    return null;
  }
};
async function handle(x, m) {
  const { req } = x,
    p = m.params || {},
    pv = p._meta?.[META + 'protocolVersion'],
    head = req.headers.get('MCP-Protocol-Version'),
    modern = !!pv || head === NEW;
  if (typeof m.method !== 'string' || m.id === undefined || m.id === null) return null; // notification ou réponse : rien à renvoyer
  if (modern) {
    if ((pv && pv !== NEW) || (!pv && head !== NEW))
      return oops(m.id, -32022, 'Unsupported protocol version', 400, { supported: [NEW, ...OLD], requested: pv || head });
    const h = req.headers.get('Mcp-Method'),
      n = req.headers.get('Mcp-Name');
    if (pv !== head || (h && h !== m.method) || (n && m.method === 'tools/call' && unb(n) !== p.name))
      return oops(m.id, -32020, 'Header mismatch', 400);
  } else if (head && !OLD.includes(head) && m.method !== 'initialize')
    return oops(m.id, -32022, 'Unsupported protocol version', 400, { supported: [NEW, ...OLD], requested: head });
  const ok = (r, cache) =>
    json({
      jsonrpc: '2.0',
      id: m.id,
      result: modern
        ? {
            resultType: 'complete',
            ...(cache ? { ttlMs: 3600000, cacheScope: 'public' } : {}),
            ...r,
            _meta: { [META + 'serverInfo']: INFO },
          }
        : r,
    });
  switch (m.method) {
    case 'initialize':
      return ok({
        protocolVersion: OLD.includes(p.protocolVersion) ? p.protocolVersion : OLD[0],
        capabilities: { tools: {} },
        serverInfo: INFO,
        instructions: ABOUT,
      });
    case 'server/discover':
      return ok({ supportedVersions: [NEW, ...OLD], capabilities: { tools: {} }, serverInfo: INFO, instructions: ABOUT }, true);
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS }, true);
    case 'tools/call': {
      const f = Object.hasOwn(run, p.name) && run[p.name];
      if (!f) return oops(m.id, -32602, 'Unknown tool: ' + String(p.name).slice(0, 80));
      try {
        await limit(x.env, 'mcp:' + x.u.id, 240, 3600);
        const t = await f({ ...x, a: p.arguments && typeof p.arguments === 'object' ? p.arguments : {} });
        return ok({ content: [{ type: 'text', text: t.slice(0, 140000) }], isError: false });
      } catch (e) {
        if (!(e instanceof Fail)) console.error('mcp', p.name, e.stack || e);
        return ok({
          content: [{ type: 'text', text: e instanceof Fail ? e.message : 'Erreur du serveur Foulée. Réessaie dans un instant.' }],
          isError: true,
        });
      }
    }
    default:
      return oops(m.id, -32601, 'Method not found', modern ? 404 : 200);
  }
}
export async function mcp(env, req, url, wait) {
  const from = req.headers.get('Origin');
  if (from && from !== url.origin && !/^https:\/\/([\w-]+\.)*claude\.(ai|com)$/.test(from)) return json({ error: 'forbidden_origin' }, 403);
  const u = await bearer(env, req);
  if (!u)
    return json({ error: 'invalid_token', error_description: 'Connexion à Foulée nécessaire' }, 401, {
      'WWW-Authenticate': `Bearer ${req.headers.get('Authorization') ? 'error="invalid_token", ' : ''}resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp"`,
    });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const raw = await req.text();
  if (raw.length > 200000) return oops(null, -32600, 'Request too large', 413);
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return oops(null, -32700, 'Parse error', 400);
  }
  const x = { env, req, u, wait };
  if (Array.isArray(m)) {
    const L = [];
    for (const y of m.slice(0, 20)) {
      const r = y && typeof y === 'object' ? await handle(x, y) : oops(null, -32600, 'Invalid request');
      if (r) L.push(await r.json());
    }
    return L.length ? json(L) : new Response(null, { status: 202 });
  }
  if (!m || typeof m !== 'object') return oops(null, -32600, 'Invalid request', 400);
  return (await handle(x, m)) || new Response(null, { status: 202 });
}

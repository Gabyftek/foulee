// Discussion avec le coach : Claude répond dans Foulée, au fil de l'écriture, avec la clé API de la personne.
import { Fail, now } from './util.js';
import { load, keyFor, call, reason } from './claude.js';
import { run as DO, TOOLS } from './mcp.js';
import * as X from '../public/lib/context.js';
import { addDays, monday } from '../public/lib/plan.js';
const USE = {
    voir_seance: 'Il relit une séance…',
    voir_plan: 'Il regarde ton plan…',
    proposer_modification: 'Il prépare un changement…',
    creer_plan: 'Il écrit ton plan. Compte une à deux minutes…',
  },
  ROUNDS = 5;
const SYSTEM = `Tu es l'entraîneur de course à pied de l'appli Foulée. Tu discutes avec la personne que tu entraînes, dans l'appli, sur son téléphone.
${X.GUIDE}

Dans cette discussion :
- Réponds d'abord à la question posée. Deux à cinq phrases suffisent le plus souvent. Texte simple, sans titre ni gras ; une liste courte avec des tirets seulement si elle aide.
- Tu connais ses données ci-dessous. Pour une autre journée, utilise voir_seance ; pour le plan au-delà, voir_plan.
- Pour changer une séance à venir, utilise proposer_modification, si elle le demande ou si c'est nécessaire. Dis ensuite en une phrase ce que tu proposes : elle accepte ou refuse juste sous ta réponse. Ne dis jamais que le plan a déjà changé.
- N'écris un plan entier avec creer_plan que si elle le demande clairement.
- Pose au plus une question à la fois, seulement si la réponse change ton conseil.
- Douleur dans la poitrine, malaise, essoufflement anormal ou trouble soudain : dis d'arrêter l'effort et d'appeler le 15 ou le 112. Douleur qui dure ou qui fait boiter : repos et avis médical.
- Ne donne ni régime restrictif ni objectif de perte de poids. Si la personne parle d'un mal-être ou d'un rapport difficile à la nourriture, réponds avec soin et oriente-la vers un professionnel de santé.
- Tu restes sur la course, l'entraînement, la récupération et le matériel. Pour le reste, dis simplement que ce n'est pas ton domaine.`;

export const history = async (env, uid, n = 24) =>
  (await env.DB.prepare('SELECT role, text, day FROM chat WHERE user_id=? ORDER BY id DESC LIMIT ?').bind(uid, n).all()).results.reverse();
/* Tours alternés, en commençant par la personne, comme l'API le demande. */
export function turns(L) {
  const out = [];
  let day = null;
  for (const m of L) {
    if (!out.length && m.role !== 'user') continue;
    const t =
      m.role === 'user' && m.day !== day ? `${m.day ? `[À propos de la séance du ${m.day}]` : '[Discussion générale]'}\n${m.text}` : m.text;
    if (m.role === 'user') day = m.day;
    if (out.at(-1)?.role === m.role) out.at(-1).content += '\n\n' + t;
    else out.push({ role: m.role, content: t });
  }
  return out;
}
function about(S, D, today, date) {
  const last = S.runs.filter(r => r.date <= today).at(-1)?.date,
    d = date || last,
    said = S.comments
      .slice(0, 5)
      .map(
        c =>
          `- ${c.k.slice(2)}${c.k[0] === 's' ? ' (semaine)' : ''} : ${c.body.resume}${c.body.conseil ? ` Conseil : ${c.body.conseil}` : ''}`,
      );
  return [
    `# Données de la personne\n${X.formText(S, D, today)}`,
    `## Cette semaine\n${X.weekText(S, D, monday(today), today)}`,
    `## Prochaines séances\n${X.planText(S, D, today, addDays(today, 14))}`,
    d ? `## ${date ? 'La séance dont vous parlez' : 'Sa dernière journée courue'}\n${X.dossier(S, D, d, today)}` : '',
    said.length ? `## Tes derniers commentaires\n${said.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
/* Lit une réponse au fil de l'eau et reconstitue ses blocs, réflexion comprise : l'API les veut tels quels au tour suivant. */
export async function readStream(body, on) {
  const B = [],
    J = [],
    dec = new TextDecoder();
  let buf = '',
    stop = null;
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    const L = buf.split('\n');
    buf = L.pop();
    for (const l of L) {
      if (!l.startsWith('data:')) continue;
      const e = JSON.parse(l.slice(5));
      if (e.type === 'error') throw new Fail(503, reason(e.error) || 'Claude s’est interrompu. Réessaie dans un instant.');
      if (e.type === 'content_block_start') {
        B[e.index] = { ...e.content_block };
        J[e.index] = '';
        if (e.content_block.type === 'tool_use') on({ s: USE[e.content_block.name] || 'Il cherche…' });
      } else if (e.type === 'content_block_delta') {
        const b = B[e.index],
          d = e.delta;
        if (d.type === 'text_delta') {
          b.text += d.text;
          on({ t: d.text });
        } else if (d.type === 'input_json_delta') J[e.index] += d.partial_json;
        else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.thinking;
        else if (d.type === 'signature_delta') b.signature = (b.signature || '') + d.signature;
      } else if (e.type === 'content_block_stop' && B[e.index]?.type === 'tool_use') {
        try {
          B[e.index].input = J[e.index] ? JSON.parse(J[e.index]) : {};
        } catch {
          B[e.index].input = {};
        }
      } else if (e.type === 'message_delta') stop = e.delta.stop_reason || stop;
    }
  }
  if (!stop) throw new Fail(503, 'La réponse de Claude s’est coupée. Réessaie dans un instant.');
  return { content: B.filter(b => b && (b.type !== 'text' || b.text)), stop };
}
export async function talk(env, u, b) {
  const text = typeof b.text === 'string' ? b.text.trim() : '',
    date = /^\d{4}-\d\d-\d\d$/.test(b.day || '') ? b.day : null;
  if (!text) throw new Fail(400, 'Écris ton message.');
  if (text.length > 2000) throw new Fail(400, 'Ton message dépasse 2 000 caractères.');
  const k = await keyFor(env, u),
    { S, D, today } = await load(env, u),
    ins = await env.DB.prepare(`INSERT INTO chat(user_id,role,text,day,created) VALUES(?,'user',?,?,?) RETURNING id`)
      .bind(u.id, text, date, now())
      .first(),
    msgs = turns(await history(env, u.id)),
    tools = TOOLS.filter(t => USE[t.name]).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
    system = [
      { type: 'text', text: SYSTEM },
      { type: 'text', text: about(S, D, today, date), cache_control: { type: 'ephemeral' } },
    ],
    pipe = new TransformStream(),
    w = pipe.writable.getWriter(),
    enc = new TextEncoder(),
    // Si la page se ferme, on finit quand même : la réponse attendra dans la discussion.
    emit = o => void w.write(enc.encode(`data: ${JSON.stringify(o)}\n\n`)).catch(() => {});
  const work = (async () => {
    let said = '';
    try {
      for (let i = 0; i < ROUNDS; i++) {
        const r = await call(env, u, k, {
            max_tokens: 12000,
            stream: true,
            system,
            messages: msgs,
            tools,
            ...(i === ROUNDS - 1 ? { tool_choice: { type: 'none' } } : {}),
          }),
          gap = said ? '\n\n' : '';
        let first = true;
        const { content, stop } = await readStream(r.body, e => {
          if (e.t) {
            if (first && gap) emit({ t: gap });
            said += (first ? gap : '') + e.t;
            first = false;
          }
          emit(e);
        });
        const uses = content.filter(c => c.type === 'tool_use');
        if (stop !== 'tool_use' || !uses.length) break;
        const back = [];
        for (const c of uses) {
          let out,
            bad = false;
          try {
            if (!USE[c.name]) throw new Fail(400, 'Outil inconnu.');
            out = await DO[c.name]({ env, u, a: c.input, here: true, wait: () => {} });
          } catch (e) {
            if (!(e instanceof Fail)) console.error('chat', c.name, e.stack || e);
            bad = true;
            out = e instanceof Fail ? e.message : 'Erreur du serveur Foulée.';
          }
          back.push({ type: 'tool_result', tool_use_id: c.id, content: out.slice(0, 30000), is_error: bad });
        }
        msgs.push({ role: 'assistant', content }, { role: 'user', content: back });
      }
      said = said.trim();
      if (!said) throw new Fail(502, 'Claude a renvoyé une réponse vide. Réessaie.');
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO chat(user_id,role,text,day,created) VALUES(?,'assistant',?,?,?)`).bind(
          u.id,
          said.slice(0, 8000),
          date,
          now(),
        ),
        env.DB.prepare(
          'DELETE FROM chat WHERE user_id=?1 AND id<(SELECT id FROM chat WHERE user_id=?1 ORDER BY id DESC LIMIT 1 OFFSET 400)',
        ).bind(u.id),
      ]);
      emit({ ok: 1 });
    } catch (e) {
      if (!(e instanceof Fail)) console.error('chat', e.stack || e);
      // Sans réponse, le message n'est pas gardé : la personne le retrouve dans la zone de saisie.
      await env.DB.prepare('DELETE FROM chat WHERE id=?')
        .bind(ins.id)
        .run()
        .catch(() => {});
      emit({ e: e instanceof Fail ? e.message : 'Claude ne répond pas. Réessaie dans un instant.' });
    }
    await w.close().catch(() => {});
  })();
  return {
    work,
    res: new Response(pipe.readable, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    }),
  };
}

/**
 * Wave 65 Modular Command (`server/commands/wave65Commands.ts`):
 * - `manageLivingSpecAndSteering`: unified command for Living Shared Spec
 *   (`.taksal/spec.md` + `.taksal/spec-state.json`) and Multiplayer Collaborative
 *   Thread Steering notes (`.taksal/steering.json`).
 */
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import {
  addLivingSpecChecklistItem,
  appendLivingSpecContract,
  loadLivingSpec,
  saveLivingSpec,
  toggleLivingSpecChecklistItem,
} from '../livingSpec.ts';
import {
  acknowledgeSteeringNote,
  listSessionSteeringNotes,
  postCollaborativeSteeringNote,
  type SteeringNoteKind,
} from '../multiplayerSteering.ts';
import { home } from './shared.ts';

export const manageLivingSpecAndSteering = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice([
      'snapshot',
      'save_spec',
      'add_check',
      'toggle_check',
      'add_contract',
      'post_steering',
      'ack_steering',
    ] as const),
    title: field.text({ max: 140, optional: true }),
    goal: field.text({ max: 1600, optional: true }),
    item_id: field.text({ max: 64, optional: true }),
    item_text: field.text({ max: 280, optional: true }),
    done: field.bool({ optional: true }),
    author: field.text({ max: 64, optional: true }),
    session_id: field.int({ optional: true }),
    steering_kind: field.choice(['steer', 'constraint', 'approval_note'] as const, { optional: true }),
    steering_body: field.text({ max: 800, optional: true }),
    note_id: field.text({ max: 64, optional: true }),
  },
  output: shape({
    ok: bool(),
    spec_json: text({ max: 24_000 }),
    steering_json: text({ max: 24_000 }),
    pending_steering_count: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    let message = 'Loaded Living Shared Spec & collaborative steering queue.';

    if (input.action === 'save_spec') {
      const saved = saveLivingSpec(repoPath, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.goal !== undefined ? { goal: input.goal } : {}),
        updatedBy: input.author?.trim() || 'operator',
      });
      message = `Saved Living Shared Spec "${saved.spec.title}" (.taksal/spec.md).`;
    } else if (input.action === 'add_check') {
      const txt = (input.item_text ?? '').trim();
      if (!txt) refuse('item_text is required to add an acceptance checklist item.');
      const res = addLivingSpecChecklistItem(repoPath, txt, input.author?.trim() || 'operator');
      message = `Added checklist item "${res.added.text}" to Living Spec.`;
    } else if (input.action === 'toggle_check') {
      const id = (input.item_id ?? '').trim();
      if (!id) refuse('item_id is required to toggle a checklist item.');
      const res = toggleLivingSpecChecklistItem(repoPath, id, input.done, input.author?.trim() || 'operator');
      if (!res.found) refuse(`Checklist item "${id}" not found.`);
      message = `Updated checklist item ${id} in Living Spec.`;
    } else if (input.action === 'add_contract') {
      const txt = (input.item_text ?? '').trim();
      if (!txt) refuse('item_text is required to append a contract.');
      appendLivingSpecContract(repoPath, txt, input.author?.trim() || 'operator');
      message = `Added shared contract to .taksal/spec.md.`;
    } else if (input.action === 'post_steering') {
      const sid = Number(input.session_id ?? 0);
      const body = (input.steering_body ?? '').trim();
      if (sid <= 0 || !body) refuse('session_id and steering_body are required to post a steering note.');
      const res = postCollaborativeSteeringNote(repoPath, {
        sessionId: sid,
        author: input.author?.trim() || 'co-reviewer',
        kind: (input.steering_kind as SteeringNoteKind | undefined) ?? 'steer',
        body,
      });
      message = `Queued [${res.created.kind}] steering note for session #${sid}.`;
    } else if (input.action === 'ack_steering') {
      const nid = (input.note_id ?? '').trim();
      if (!nid) refuse('note_id is required.');
      acknowledgeSteeringNote(repoPath, nid);
      message = `Acknowledged steering note ${nid}.`;
    }

    const loaded = loadLivingSpec(repoPath);
    const notes = listSessionSteeringNotes(
      repoPath,
      input.session_id && input.session_id > 0 ? input.session_id : undefined,
    );
    const pendingCount = notes.filter((n) => !n.consumedAt).length;

    return {
      ok: true,
      spec_json: JSON.stringify(loaded.spec),
      steering_json: JSON.stringify(notes.slice(0, 30)),
      pending_steering_count: pendingCount,
      message,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

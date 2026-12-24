import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendCognitiveEvent,
  deleteGoal,
  insertGoal,
  listGoals,
  updateGoal,
} from '@/lib/db/sqlite';

export const dynamic = 'force-dynamic';

const CreateGoalSchema = z.object({
  parentId: z.string().trim().min(1).nullable().default(null),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).default(''),
  tier: z.enum(['long_term', 'medium_term', 'immediate', 'maintenance', 'exploration']),
  origin: z.enum(['human', 'ai']).default('human'),
  status: z.enum(['active', 'blocked', 'completed', 'abandoned']).default('active'),
  progress: z.number().min(0).max(100).default(0),
  importance: z.number().min(0).max(1).default(0.7),
  urgency: z.number().min(0).max(1).default(0.5),
  feasibility: z.number().min(0).max(1).default(0.7),
  risk: z.number().min(0).max(1).default(0.2),
  resourceReadiness: z.number().min(0).max(1).default(0.6),
  dependencies: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
});

const PatchGoalSchema = CreateGoalSchema.partial().extend({
  id: z.string().trim().min(1),
});

export async function GET() {
  return NextResponse.json({ goals: listGoals() });
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
  const parsed = CreateGoalSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid goal fields.' },
      { status: 400 },
    );
  }
  const goal = insertGoal(parsed.data);
  appendCognitiveEvent({
    phase: 'PLAN',
    module: 'Goal Management',
    summary: `Added goal: ${goal.title}`,
    detail: `${goal.tier.replace('_', ' ')} goal · priority score ${goal.priorityScore.toFixed(1)}.`,
    severity: 'info',
  });
  return NextResponse.json({ goal }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }
  const parsed = PatchGoalSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid goal update fields.' }, { status: 400 });
  }
  const { id, ...patch } = parsed.data;
  const updated = updateGoal(id, patch);
  if (!updated) return NextResponse.json({ error: 'Goal not found.' }, { status: 404 });
  return NextResponse.json({ goal: updated });
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Goal id is required.' }, { status: 400 });
  const removed = deleteGoal(id);
  if (!removed) return NextResponse.json({ error: 'Goal not found.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

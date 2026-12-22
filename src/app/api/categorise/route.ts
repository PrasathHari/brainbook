import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { processNoteCategorisation } from '@/lib/categorise';

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as {
      noteId?: unknown;
      content?: unknown;
      userId?: unknown;
    } | null;

    const noteId = typeof body?.noteId === 'string' ? body.noteId.trim() : '';
    const content = typeof body?.content === 'string' ? body.content : '';
    const bodyUserId =
      typeof body?.userId === 'string' ? body.userId.trim() : '';

    if (bodyUserId && bodyUserId !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (!noteId || !content.trim()) {
      return NextResponse.json(
        { error: 'Missing noteId or content' },
        { status: 400 }
      );
    }

    const result = await processNoteCategorisation(noteId, content, user.id);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Categorisation API error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

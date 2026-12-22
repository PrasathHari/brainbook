import { NextResponse } from 'next/server';
import { processNoteCategorisation } from '@/lib/categorise';

export async function POST(request: Request) {
  try {
    const { noteId, content, userId } = await request.json();

    if (!noteId || !content || !userId) {
      return NextResponse.json(
        { error: 'Missing noteId, content, or userId' },
        { status: 400 }
      );
    }

    const result = await processNoteCategorisation(noteId, content, userId);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Categorisation API error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

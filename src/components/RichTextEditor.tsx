'use client';

import { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Heading2,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Link2,
  Undo2,
  Redo2,
  Check,
  CloudOff,
  Loader2,
  Wifi,
  X,
} from 'lucide-react';
import { stripHtml, toEditorHtml } from '@/lib/rich-text';

interface RichTextEditorProps {
  initialContent: string;
  isSaving: boolean;
  isOnline?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  saveLabel?: string;
  onSave: (htmlContent: string) => Promise<void>;
  onCancel: () => void;
}

export function RichTextEditor({
  initialContent,
  isSaving,
  isOnline = true,
  placeholder = 'Write your note...',
  ariaLabel = 'Edit note content',
  saveLabel = 'Save',
  onSave,
  onCancel,
}: RichTextEditorProps) {
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [hasContent, setHasContent] = useState(() => Boolean(stripHtml(initialContent).trim()));
  const linkInputRef = useRef<HTMLInputElement>(null);

  const onSaveRef = useRef(onSave);
  const onCancelRef = useRef(onCancel);
  const showLinkInputRef = useRef(showLinkInput);

  useEffect(() => {
    onSaveRef.current = onSave;
    onCancelRef.current = onCancel;
    showLinkInputRef.current = showLinkInput;
  });

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            rel: 'noopener noreferrer nofollow',
            target: '_blank',
          },
        },
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: toEditorHtml(initialContent),
    autofocus: 'end',
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        class:
          'brainbook-prose min-h-[72px] max-h-72 overflow-y-auto px-3 py-2.5 text-sm sm:text-base text-slate-900 dark:text-slate-100 focus:outline-none',
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          const currentHtml = editorRef.current?.getHTML() ?? '';
          if (stripHtml(currentHtml).trim()) {
            void onSaveRef.current(currentHtml);
          }
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          if (showLinkInputRef.current) {
            setShowLinkInput(false);
          } else {
            onCancelRef.current();
          }
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      setHasContent(Boolean(stripHtml(ed.getHTML()).trim()));
    },
  });

  const editorRef = useRef(editor);
  useEffect(() => {
    editorRef.current = editor;
  });

  useEffect(() => {
    if (showLinkInput) {
      linkInputRef.current?.focus();
    }
  }, [showLinkInput]);

  const handleSaveClick = () => {
    if (!editor || isSaving) return;
    const html = editor.getHTML();
    if (!stripHtml(html).trim()) return;
    void onSave(html);
  };

  const handleOpenLinkBar = () => {
    if (!editor) return;
    const currentHref = (editor.getAttributes('link').href as string) || '';
    setLinkUrl(currentHref);
    setShowLinkInput((prev) => !prev);
  };

  const handleApplyLink = () => {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const normalized = /^https?:\/\/|^mailto:|^\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    }
    setShowLinkInput(false);
    setLinkUrl('');
  };

  const toolbarBtnClass = (active: boolean) =>
    `p-1.5 rounded-lg transition-colors ${
      active
        ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300'
        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 hover:text-slate-800 dark:hover:text-slate-100'
    }`;

  return (
    <div className="flex-1 min-w-0 space-y-2" data-testid="wysiwyg-editor">
      <div
        className={`rounded-xl border overflow-hidden shadow-xs transition-colors ${
          isOnline
            ? 'border-blue-500 bg-slate-50/80 dark:bg-slate-800/80'
            : 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
        }`}
      >
        {/* Formatting Toolbar */}
        {editor && (
          <div
            role="toolbar"
            aria-label="Formatting options"
            className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/60"
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleBold().run()}
              aria-label="Bold"
              aria-pressed={editor.isActive('bold')}
              title="Bold (Cmd+B)"
              className={toolbarBtnClass(editor.isActive('bold'))}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              aria-label="Italic"
              aria-pressed={editor.isActive('italic')}
              title="Italic (Cmd+I)"
              className={toolbarBtnClass(editor.isActive('italic'))}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              aria-label="Underline"
              aria-pressed={editor.isActive('underline')}
              title="Underline (Cmd+U)"
              className={toolbarBtnClass(editor.isActive('underline'))}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              aria-label="Strikethrough"
              aria-pressed={editor.isActive('strike')}
              title="Strikethrough"
              className={toolbarBtnClass(editor.isActive('strike'))}
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleCode().run()}
              aria-label="Inline code"
              aria-pressed={editor.isActive('code')}
              title="Inline code"
              className={toolbarBtnClass(editor.isActive('code'))}
            >
              <Code className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              aria-label="Heading"
              aria-pressed={editor.isActive('heading', { level: 2 })}
              title="Heading"
              className={toolbarBtnClass(editor.isActive('heading', { level: 2 }))}
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              aria-label="Bullet list"
              aria-pressed={editor.isActive('bulletList')}
              title="Bullet list"
              className={toolbarBtnClass(editor.isActive('bulletList'))}
            >
              <List className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              aria-label="Numbered list"
              aria-pressed={editor.isActive('orderedList')}
              title="Numbered list"
              className={toolbarBtnClass(editor.isActive('orderedList'))}
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleTaskList().run()}
              aria-label="Checklist"
              aria-pressed={editor.isActive('taskList')}
              title="Checklist"
              className={toolbarBtnClass(editor.isActive('taskList'))}
            >
              <ListTodo className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              aria-label="Quote"
              aria-pressed={editor.isActive('blockquote')}
              title="Quote"
              className={toolbarBtnClass(editor.isActive('blockquote'))}
            >
              <Quote className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleOpenLinkBar}
              aria-label="Add link"
              aria-pressed={editor.isActive('link') || showLinkInput}
              title="Add or edit link"
              className={toolbarBtnClass(editor.isActive('link') || showLinkInput)}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:inline-block" />

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              aria-label="Undo"
              title="Undo"
              className={`${toolbarBtnClass(false)} disabled:opacity-30 hidden sm:inline-flex`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              aria-label="Redo"
              title="Redo"
              className={`${toolbarBtnClass(false)} disabled:opacity-30 hidden sm:inline-flex`}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Inline Link URL Input */}
        {showLinkInput && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-700 bg-blue-50/50 dark:bg-blue-950/20 text-xs">
            <input
              ref={linkInputRef}
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setShowLinkInput(false);
                }
              }}
              placeholder="https://example.com"
              className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={handleApplyLink}
              className="px-2.5 py-1 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 shrink-0"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLinkInput(false);
                editor?.chain().focus().run();
              }}
              aria-label="Close link input"
              className="p-1 rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Editable Surface */}
        <EditorContent editor={editor} />
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span
            data-testid="editor-mode-indicator"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              isOnline
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
            }`}
          >
            {isOnline ? (
              <>
                <Wifi className="w-3 h-3 text-emerald-500" />
                <span>Online · Syncs immediately</span>
              </>
            ) : (
              <>
                <CloudOff className="w-3 h-3 text-amber-500" />
                <span>Offline edit · Saved locally</span>
              </>
            )}
          </span>
          <span className="hidden sm:inline text-slate-400 dark:text-slate-500 text-[11px]">
            Cmd+Enter to save, Esc to cancel
          </span>
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            className="px-2.5 py-1 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveClick}
            disabled={isSaving || !hasContent}
            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-white font-medium shadow-2xs transition-colors disabled:opacity-50 ${
              isOnline
                ? 'bg-blue-600 hover:bg-blue-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            <span>{saveLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';

function describeActiveBlock(docSize, nodeTypeName, pos) {
  const safeRatio = docSize > 0 ? Math.max(1, Math.ceil((pos / docSize) * 10)) : 1;
  return `${nodeTypeName} #${safeRatio}`;
}

export function CollaborativeEditor({
  ydoc,
  provider,
  userName,
  userColor,
  role,
  collaborators,
  onActiveBlockChange,
}) {
  const isEditable = role !== 'viewer';

  const editor = useEditor(
    {
      editable: isEditable,
      extensions: [
        StarterKit.configure({
          history: false,
        }),
        Collaboration.configure({
          document: ydoc,
        }),
        CollaborationCursor.configure({
          provider,
          user: {
            name: userName,
            color: userColor,
          },
        }),
      ],
      editorProps: {
        attributes: {
          class: 'syncdoc-prosemirror',
          spellcheck: 'true',
        },
      },
      onSelectionUpdate: ({ editor: currentEditor }) => {
        const { $from } = currentEditor.state.selection;
        const parentNode = $from.parent;
        const blockLabel = describeActiveBlock(
          currentEditor.state.doc.content.size,
          parentNode.type.name,
          $from.pos
        );
        onActiveBlockChange(blockLabel);
      },
      onBlur: () => {
        onActiveBlockChange(null);
      },
    },
    [ydoc, provider, userName, userColor, isEditable]
  );

  useEffect(() => {
    if (editor && editor.isEditable !== isEditable) {
      editor.setEditable(isEditable);
    }
  }, [editor, isEditable]);

  const remoteEditors = collaborators.filter((c) => !c.isSelf && c.activeBlockId !== null);

  return (
    <div className="editor-card">
      <div className="editor-toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('heading', { level: 1 }) ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            H1
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('heading', { level: 2 }) ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('bold') ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            Bold
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('italic') ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            Italic
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('bulletList') ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            Bullet List
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable}
            className={editor?.isActive('codeBlock') ? 'active' : ''}
            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          >
            Code Block
          </button>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            disabled={!editor || !isEditable || !editor.can().undo()}
            onClick={() => editor?.chain().focus().undo().run()}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!editor || !isEditable || !editor.can().redo()}
            onClick={() => editor?.chain().focus().redo().run()}
          >
            Redo
          </button>
        </div>
      </div>

      {!isEditable ? (
        <div className="readonly-banner">
          Read-only mode: viewers can observe live updates and cursors, but edits are disabled.
        </div>
      ) : null}

      {remoteEditors.length > 0 ? (
        <div className="block-indicators">
          {remoteEditors.map((collab) => (
            <span
              key={collab.clientId}
              className="block-indicator-tag"
              style={{ backgroundColor: `${collab.color}1A`, borderColor: collab.color }}
            >
              <strong>{collab.name}</strong> is editing <code>{collab.activeBlockId}</code>
            </span>
          ))}
        </div>
      ) : null}

      <div className="editor-surface">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

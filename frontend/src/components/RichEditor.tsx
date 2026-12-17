import Link from "@tiptap/extension-link";
import Mention from "@tiptap/extension-mention";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionProps } from "@tiptap/suggestion";
import clsx from "clsx";
import { Bold, Italic, List, ListOrdered, Quote } from "lucide-react";
import { useEffect, useRef } from "react";
import type { User } from "@/lib/types";

/**
 * Tiptap editor. Output HTML is sanitized again on the server (nh3);
 * mentions render as <span data-type="mention" data-id=".."> which the server parses for notifications.
 */
export function RichEditor({
  value,
  onChange,
  placeholder,
  users,
  onSubmit,
  minimal,
  autoFocus,
  editorRef,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  users?: User[];
  onSubmit?: () => void;
  minimal?: boolean;
  autoFocus?: boolean;
  editorRef?: React.MutableRefObject<Editor | null>;
}) {
  const usersRef = useRef<User[]>(users ?? []);
  usersRef.current = users ?? [];
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, codeBlock: false }),
      Link.configure({ openOnClick: false, autolink: true, protocols: ["http", "https", "mailto"] }),
      Mention.configure({
        HTMLAttributes: { class: "mention" },
        renderText: ({ node }) => `@${node.attrs.label}`,
        suggestion: {
          items: ({ query }) =>
            usersRef.current
              .filter((u) => u.full_name.toLowerCase().includes(query.toLowerCase()))
              .slice(0, 6)
              .map((u) => ({ id: String(u.id), label: u.full_name })),
          render: mentionPopup,
        },
      }),
    ],
    content: value || "",
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: { class: "prose-rt text-sm", "data-placeholder": placeholder ?? "" },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && submitRef.current) {
          submitRef.current();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  // external reset (e.g. after sending a comment)
  useEffect(() => {
    if (editor && value === "" && !editor.isEmpty) editor.commands.clearContent();
  }, [value, editor]);

  // placeholder on the first empty paragraph
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const first = editor.view.dom.querySelector("p");
      editor.view.dom.querySelectorAll("p.is-editor-empty").forEach((p) => p.classList.remove("is-editor-empty"));
      if (editor.isEmpty && first) {
        first.classList.add("is-editor-empty");
        first.setAttribute("data-placeholder", placeholder ?? "");
      }
    };
    update();
    editor.on("update", update);
    return () => {
      editor.off("update", update);
    };
  }, [editor, placeholder]);

  return (
    <div className="rounded border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20">
      {!minimal && editor && (
        <div className="flex gap-0.5 border-b border-line px-1 py-0.5">
          <ToolBtn active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()} label="Bold">
            <Bold className="h-3.5 w-3.5" />
          </ToolBtn>
          <ToolBtn active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()} label="Italic">
            <Italic className="h-3.5 w-3.5" />
          </ToolBtn>
          <ToolBtn active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()} label="Bulleted list">
            <List className="h-3.5 w-3.5" />
          </ToolBtn>
          <ToolBtn active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="Numbered list">
            <ListOrdered className="h-3.5 w-3.5" />
          </ToolBtn>
          <ToolBtn active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()} label="Quote">
            <Quote className="h-3.5 w-3.5" />
          </ToolBtn>
        </div>
      )}
      <EditorContent editor={editor} className="max-h-80 overflow-y-auto px-2.5 py-1.5" />
    </div>
  );
}

function ToolBtn({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={clsx("grid h-6 w-6 place-items-center rounded text-muted hover:bg-subtle hover:text-fg", active && "bg-subtle text-fg")}
    >
      {children}
    </button>
  );
}

type Item = { id: string; label: string };

/** Minimal suggestion dropdown without extra dependencies. */
function mentionPopup() {
  let el: HTMLDivElement | null = null;
  let items: Item[] = [];
  let selected = 0;
  let command: ((i: Item) => void) | null = null;

  const draw = () => {
    if (!el) return;
    el.innerHTML = "";
    if (!items.length) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    items.forEach((it, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = it.label;
      b.className = "block w-full truncate rounded px-2 py-1 text-left text-sm " + (i === selected ? "bg-subtle" : "hover:bg-subtle");
      b.onmousedown = (e) => {
        e.preventDefault();
        command?.(it);
      };
      el!.appendChild(b);
    });
  };
  const place = (props: SuggestionProps<Item>) => {
    const r = props.clientRect?.();
    if (!el || !r) return;
    el.style.left = `${Math.min(r.left, window.innerWidth - 230)}px`;
    el.style.top = `${r.bottom + 4}px`;
  };
  return {
    onStart: (props: SuggestionProps<Item>) => {
      el = document.createElement("div");
      el.className = "fixed z-[70] w-56 rounded-md border border-line bg-surface p-1 shadow-pop";
      document.body.appendChild(el);
      items = props.items;
      selected = 0;
      command = (i) => props.command(i);
      draw();
      place(props);
    },
    onUpdate: (props: SuggestionProps<Item>) => {
      items = props.items;
      selected = 0;
      command = (i) => props.command(i);
      draw();
      place(props);
    },
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") {
        selected = (selected + 1) % items.length;
        draw();
        return true;
      }
      if (event.key === "ArrowUp") {
        selected = (selected + items.length - 1) % items.length;
        draw();
        return true;
      }
      if (event.key === "Enter") {
        command?.(items[selected]);
        return true;
      }
      if (event.key === "Escape") {
        if (el) el.style.display = "none";
        return true;
      }
      return false;
    },
    onExit: () => {
      el?.remove();
      el = null;
    },
  };
}

/** Render server-sanitized HTML. */
export function RichText({ html, className }: { html: string; className?: string }) {
  return <div className={clsx("prose-rt break-words text-sm", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

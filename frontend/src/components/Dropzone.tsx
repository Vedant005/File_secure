import { useCallback, useRef, useState } from "react";
import { FolderOpen, UploadCloud, X } from "lucide-react";
import type { FileWithPath } from "../lib/crypto/bundle";
import { formatBytes } from "../lib/format";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

interface DropzoneProps {
  multiple?: boolean;
  allowFolders?: boolean;
  title: string;
  subtitle: string;
  items: FileWithPath[];
  onChange: (items: FileWithPath[]) => void;
}

async function readEntry(entry: FileSystemEntry, prefix = ""): Promise<FileWithPath[]> {
  if (entry.isFile) {
    return new Promise((resolve) => {
      (entry as FileSystemFileEntry).file((file) => {
        resolve([{ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name }]);
      });
    });
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const entries: FileSystemEntry[] = [];
    const readBatch = (): Promise<FileSystemEntry[]> =>
      new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
    while (true) {
      const batch = await readBatch();
      if (batch.length === 0) break;
      entries.push(...batch);
    }
    const nested = await Promise.all(
      entries.map((child) =>
        readEntry(child, prefix ? `${prefix}/${entry.name}` : entry.name)
      )
    );
    return nested.flat();
  }
  return [];
}

export function Dropzone({
  multiple = true,
  allowFolders = true,
  title,
  subtitle,
  items,
  onChange,
}: DropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (list: FileList | null) => {
      if (!list || list.length === 0) return;
      const mapped: FileWithPath[] = Array.from(list).map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      }));
      onChange(multiple ? [...items, ...mapped] : [mapped[0]]);
    },
    [items, multiple, onChange]
  );

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);

      const dtItems = e.dataTransfer.items;
      if (dtItems && dtItems.length > 0 && "webkitGetAsEntry" in dtItems[0]) {
        const entries = Array.from(dtItems)
          .map((item) => item.webkitGetAsEntry())
          .filter((entry): entry is FileSystemEntry => entry !== null);
        if (entries.length > 0) {
          const collected = (await Promise.all(entries.map((en) => readEntry(en)))).flat();
          if (collected.length > 0) {
            onChange(multiple ? [...items, ...collected] : [collected[0]]);
            return;
          }
        }
      }
      handleFiles(e.dataTransfer.files);
    },
    [handleFiles, items, multiple, onChange]
  );

  const totalSize = items.reduce((acc, item) => acc + item.file.size, 0);

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-all",
          dragging
            ? "border-emerald-500 bg-emerald-500/10"
            : "border-border bg-bg/60 hover:border-fg/30 hover:bg-surface-2/40"
        )}
      >
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface text-fg shadow-sm">
          <UploadCloud className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-fg">{title}</p>
        <p className="mt-1 max-w-md text-xs text-muted">{subtitle}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            Select {multiple ? "Files" : "File"}
          </Button>
          {allowFolders && multiple ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                folderInputRef.current?.click();
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Select Folder
            </Button>
          ) : null}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {allowFolders && multiple ? (
          <input
            ref={folderInputRef}
            type="file"
            className="hidden"
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        ) : null}
      </div>

      {items.length > 0 ? (
        <div className="rounded-xl border border-border bg-bg p-3">
          <div className="mb-2 flex items-center justify-between text-xs text-muted">
            <span>
              {items.length} {items.length === 1 ? "file" : "files"} ·{" "}
              <span className="font-mono text-fg">{formatBytes(totalSize)}</span>
            </span>
            <button
              type="button"
              className="text-xs text-red-500 hover:underline"
              onClick={() => onChange([])}
            >
              Clear all
            </button>
          </div>
          <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {items.map((item, idx) => (
              <li
                key={`${item.relativePath}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface px-3 py-1.5 text-xs"
              >
                <span className="truncate font-mono text-fg">{item.relativePath}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-muted">{formatBytes(item.file.size)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item.relativePath}`}
                    className="text-muted hover:text-red-500"
                    onClick={() => onChange(items.filter((_, i) => i !== idx))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

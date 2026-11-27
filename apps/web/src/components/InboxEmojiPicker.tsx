"use client";

import { useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import dynamic from "next/dynamic";
import { Smile } from "lucide-react";

type EmojiCatalogProps = { dark: boolean; onSelect: (emoji: string) => void };

const EmojiCatalog = dynamic<EmojiCatalogProps>(async () => {
  const { default: Picker, EmojiStyle, Theme, SuggestionMode } = await import("emoji-picker-react");
  return function Catalog({ dark, onSelect }: EmojiCatalogProps) {
    return (
      <Picker
        onEmojiClick={({ emoji }) => onSelect(emoji)}
        emojiStyle={EmojiStyle.NATIVE}
        theme={dark ? Theme.DARK : Theme.LIGHT}
        suggestedEmojisMode={SuggestionMode.RECENT}
        autoFocusSearch={false}
        previewConfig={{ showPreview: false }}
        width="100%"
        height="100%"
      />
    );
  };
}, { ssr: false, loading: () => <div role="status" className="p-4 text-sm">Loading emojis…</div> });

export function InboxEmojiPicker({ dark, disabled, buttonClassName, onSelect }: EmojiCatalogProps & {
  disabled: boolean;
  buttonClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const insertedEmoji = useRef(false);
  return (
    <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" title="Emoji" aria-label="Emoji" disabled={disabled} className={buttonClassName}>
          <Smile aria-hidden="true" className="size-4" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label="Choose an emoji"
          align="start"
          side="top"
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            if (insertedEmoji.current) event.preventDefault();
            insertedEmoji.current = false;
          }}
          className="z-[60] h-[min(25rem,55dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-lg bg-white shadow-lg dark:bg-[#233138]"
        >
          <EmojiCatalog dark={dark} onSelect={(emoji) => {
            insertedEmoji.current = true;
            setOpen(false);
            onSelect(emoji);
          }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

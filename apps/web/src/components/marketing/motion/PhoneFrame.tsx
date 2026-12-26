// A phone with a sample WhatsApp chat, shared by the public demos.
import { Camera, Mic, Paperclip, Smile } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./showcase.module.css";

export function PhoneFrame({ name, status, look, children }: { name: string; status: string; look?: string; children: ReactNode }) {
  return <div className={styles.phone} data-look={look}>
    <div className={styles.screen}>
      <div className={styles.island} aria-hidden="true" />
      <div className={styles.phoneHead}><i aria-hidden="true">{name.slice(0, 1)}</i><span>{name}<small>{status}</small></span></div>
      <div className={styles.phoneBody}>{children}</div>
      <div className={styles.typing} aria-hidden="true"><span><Smile size={17} />Message<Paperclip size={16} /><Camera size={17} /></span><i><Mic size={17} /></i></div>
    </div>
  </div>;
}

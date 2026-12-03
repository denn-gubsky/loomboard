import { Plus } from "lucide-react";
import { useConversations } from "../state/conversations";
import { useAppI18n } from "../i18n";

export default function NewChatButton() {
  const { create } = useConversations();
  const { t } = useAppI18n();
  return (
    <button className="new-chat" onClick={() => create()} title={t.chats.newChat}>
      <Plus size={16} /> <span className="label">{t.chats.newChat}</span>
    </button>
  );
}

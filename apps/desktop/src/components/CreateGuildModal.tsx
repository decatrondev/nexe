import { type FormEvent, useState } from "react";
import { useGuildStore } from "../stores/guild";
import { useAuthStore } from "../stores/auth";
import { FREE_TIER_LIMITS } from "../lib/limits";
import { Modal, ModalTitle, ModalDescription, ModalFooter, Button, Input, TextArea, Alert, Toggle } from "@nexe/ui";
import { errorText, tr } from "../i18n";

interface CreateGuildModalProps {
  onClose: () => void;
}

export default function CreateGuildModal({ onClose }: CreateGuildModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isStreamerServer, setIsStreamerServer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const createGuild = useGuildStore((s) => s.createGuild);
  const guilds = useGuildStore((s) => s.guilds);
  const user = useAuthStore((s) => s.user);

  const ownedCount = guilds.filter((g) => g.ownerId === user?.id).length;
  const atLimit = ownedCount >= FREE_TIER_LIMITS.MAX_SERVERS_OWNED;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError("");
    setLoading(true);
    try {
      await createGuild(name.trim(), description.trim(), isStreamerServer);
      onClose();
    } catch (err) {
      setError(errorText(err, tr("Failed to create server")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open onClose={onClose}>
      <ModalTitle>{tr("Create a Server")}</ModalTitle>
      <ModalDescription>
        {tr("{n}/{max} servers", { n: ownedCount, max: FREE_TIER_LIMITS.MAX_SERVERS_OWNED })}
      </ModalDescription>

      {atLimit && (
        <Alert variant="warning" className="mb-4">
          {tr("You've reached the maximum of {n} servers", { n: FREE_TIER_LIMITS.MAX_SERVERS_OWNED })}
        </Alert>
      )}

      {error && (
        <Alert variant="error" className="mb-4">{error}</Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={tr("Server Name")}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder={tr("My Awesome Server")}
          autoFocus
        />

        <TextArea
          label={tr("Description")}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder={tr("What is this server about?")}
        />

        <Toggle
          checked={isStreamerServer}
          onChange={setIsStreamerServer}
          label={tr("Streamer Server")}
        />

        <ModalFooter>
          <Button variant="secondary" type="button" onClick={onClose} fullWidth>
            {tr("Cancel")}
          </Button>
          <Button
            type="submit"
            loading={loading}
            disabled={!name.trim() || atLimit}
            fullWidth
          >
            {tr("Create")}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

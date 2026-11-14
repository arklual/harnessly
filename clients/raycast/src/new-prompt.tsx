import { Action, ActionPanel, Form, open, showToast, Toast, useNavigation } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useState } from "react";
import { createChat, describeError, listProjects, Project } from "./api";
import { connOf, Instance, loadInstances } from "./instances";

type Row = { instance: Instance; project: Project };
type Loaded = { instances: Instance[]; rows: Row[]; errors: string[] };

async function loadAll(): Promise<Loaded> {
  const instances = await loadInstances();
  const rows: Row[] = [];
  const errors: string[] = [];
  await Promise.all(
    instances.map(async (instance) => {
      try {
        const r = await listProjects(connOf(instance));
        for (const project of r.projects) rows.push({ instance, project });
      } catch (e) {
        errors.push(`${instance.name}: ${describeError(e)}`);
      }
    }),
  );
  rows.sort((a, b) => b.project.lastUsedAt - a.project.lastUsedAt);
  return { instances, rows, errors };
}

const rowKey = (r: Row) => `${r.instance.id}|${r.project.machineId}|${r.project.projectId || r.project.cwd}`;

export function NewPromptForm(props: { instanceId?: string; machineId?: string; projectId?: string }) {
  const { data, isLoading } = useCachedPromise(loadAll);
  const [key, setKey] = useState<string | undefined>();
  const nav = useNavigation();

  const rows = data?.rows ?? [];
  const multi = (data?.instances.length ?? 0) > 1;
  const preselected = rows.find(
    (r) =>
      r.instance.id === props.instanceId &&
      r.project.machineId === props.machineId &&
      (!props.projectId || r.project.projectId === props.projectId),
  );
  const current = rows.find((r) => rowKey(r) === key) ?? preselected ?? rows[0];
  const providers = current?.project.providers?.length ? current.project.providers : ["claude", "codex"];

  async function submit(values: { project: string; provider: string; model: string; worktree: boolean; text: string }) {
    const row = rows.find((r) => rowKey(r) === values.project) ?? current;
    if (!row) {
      await showToast({ style: Toast.Style.Failure, title: "Choose a project" });
      return;
    }
    if (!values.text.trim()) {
      await showToast({ style: Toast.Style.Failure, title: "Write the first message" });
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: "Starting chat..." });
    try {
      const r = await createChat(connOf(row.instance), {
        machineId: row.project.machineId,
        ...(row.project.projectId ? { projectId: row.project.projectId } : { cwd: row.project.cwd }),
        provider: values.provider || undefined,
        model: values.model.trim() || undefined,
        worktree: values.worktree || undefined,
        text: values.text.trim(),
      });
      if (r.delivery === "failed") {
        toast.style = Toast.Style.Failure;
        toast.title = "Could not start the chat";
        toast.message = r.error;
        return;
      }
      toast.style = Toast.Style.Success;
      if (r.url) {
        toast.title = "Chat started";
        await open(r.url);
      } else {
        toast.title = "Queued";
        toast.message = "The machine is off; the chat starts when it connects";
      }
      try {
        nav.pop();
      } catch {
        // top-level command: nothing to pop
      }
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not start the chat";
      toast.message = describeError(e);
    }
  }

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Start Chat" onSubmit={submit} />
        </ActionPanel>
      }
    >
      {data && data.instances.length === 0 ? (
        <Form.Description text="No hub connected. Run Connect Hub first." />
      ) : null}
      {data?.errors.length ? <Form.Description title="Problems" text={data.errors.join("\n")} /> : null}
      <Form.Dropdown id="project" title="Project" value={current ? rowKey(current) : undefined} onChange={setKey}>
        {rows.map((r) => (
          <Form.Dropdown.Item
            key={rowKey(r)}
            value={rowKey(r)}
            title={`${multi ? `${r.instance.name} / ` : ""}${r.project.name || r.project.cwd}`}
            icon={r.project.online ? "🟢" : "⚪️"}
            keywords={[r.project.machineName, r.project.cwd]}
          />
        ))}
      </Form.Dropdown>
      {current ? (
        <Form.Description
          title="Machine"
          text={`${current.project.machineName}${current.project.online ? "" : " (offline, the prompt will be queued)"}`}
        />
      ) : null}
      <Form.Dropdown id="provider" title="Provider" defaultValue="claude">
        {providers.map((p) => (
          <Form.Dropdown.Item key={p} value={p} title={p} />
        ))}
      </Form.Dropdown>
      <Form.TextField id="model" title="Model" placeholder="Optional, leave empty for the default" />
      <Form.Checkbox id="worktree" label="Work in a separate git worktree" defaultValue={false} />
      <Form.TextArea id="text" title="Prompt" placeholder="What should the agent do?" autoFocus />
    </Form>
  );
}

export default function Command() {
  return <NewPromptForm />;
}

import { useCallback, useRef, useState } from "react";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Card, ErrorBanner, IconButton, PageHeader, PrimaryButton, StateView } from "../../src/components/ui";
import { canViewAssignedAgentTasks } from "../../src/lib/agentTasks";
import { api, ApiClientError } from "../../src/lib/api";
import { useAuth } from "../../src/store/auth";
import { radius, space, usePalette } from "../../src/theme";

const TASKS_PATH = "/api/v1/agent-tasks";
const STATUSES = [
  { value: "IN_PROGRESS", label: "In progress", tone: "info" },
  { value: "TODO", label: "To do", tone: "neutral" },
  { value: "DONE", label: "Done", tone: "success" },
] as const;
type TaskStatus = (typeof STATUSES)[number]["value"];

interface AgentTask {
  id: string;
  assigneeId: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueAt: string | null;
}

type Operation = { kind: "load" } | { kind: "save"; id: string; status: TaskStatus };

function statusActionLabel(status: TaskStatus, current: string): string {
  if (status === "IN_PROGRESS") return "Start task";
  if (status === "DONE") return "Mark done";
  return current === "DONE" ? "Reopen task" : "Move to to-do";
}

function dueLabel(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `Due ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
}

export default function AgentTasksScreen() {
  const user = useAuth((state) => state.user);
  if (!user) return <Redirect href="/login" />;
  if (!canViewAssignedAgentTasks(user)) return <Redirect href="/(tabs)/inbox" />;
  return <AssignedTasks key={user.id} userId={user.id} />;
}

function AssignedTasks({ userId }: { userId: string }) {
  const colors = usePalette();
  const router = useRouter();
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setOperation({ kind: "load" });
    setError(null);
    try {
      const rows = await api.get<AgentTask[]>(`${TASKS_PATH}?assigneeId=${encodeURIComponent(userId)}`);
      setTasks(rows.filter((task) => task.assigneeId === userId));
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : "Unable to load tasks.");
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }, [userId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function updateStatus(task: AgentTask, status: TaskStatus) {
    if (busy.current || task.assigneeId !== userId) return;
    busy.current = true;
    setOperation({ kind: "save", id: task.id, status });
    setError(null);
    try {
      const saved = await api.patch<AgentTask>(`${TASKS_PATH}/${encodeURIComponent(task.id)}/status`, { status });
      setTasks((rows) => rows?.flatMap((row) => {
        if (row.id !== task.id) return [row];
        return saved.assigneeId === userId ? [saved] : [];
      }) ?? null);
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.status === 404) {
        setTasks((rows) => rows?.filter((row) => row.id !== task.id) ?? null);
      }
      setError(caught instanceof ApiClientError ? caught.message : "Unable to update the task.");
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }

  const orderedTasks = [...(tasks ?? [])].sort((left, right) => {
    const order = (task: AgentTask) => {
      const index = STATUSES.findIndex(({ value }) => value === task.status);
      return index < 0 ? STATUSES.length : index;
    };
    return order(left) - order(right);
  });

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <IconButton
          icon="arrow-back"
          label="Back to inbox"
          onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inbox")}
        />
        <View style={styles.heading}>
          <PageHeader title="My tasks" subtitle="Follow up on work assigned to you." />
        </View>
      </View>
      {error && tasks !== null && (
        <View style={styles.error}><ErrorBanner message={error} /></View>
      )}
      <FlatList
        contentContainerStyle={styles.list}
        data={orderedTasks}
        keyExtractor={(task) => task.id}
        refreshControl={(
          <RefreshControl
            onRefresh={() => void load()}
            refreshing={tasks !== null && operation?.kind === "load"}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
        ListEmptyComponent={tasks === null ? (
          error ? (
            <StateView
              icon="alert-circle-outline"
              title="Could not load tasks"
              body={error}
              action={<PrimaryButton compact label="Try again" onPress={() => void load()} />}
            />
          ) : (
            <StateView title="Loading tasks…" body="Checking your workspace for assigned tasks." loading />
          )
        ) : (
          <StateView icon="checkbox-outline" title="No assigned tasks" body="Tasks assigned to you will appear here." />
        )}
        renderItem={({ item }) => {
          const status = STATUSES.find(({ value }) => value === item.status);
          const due = dueLabel(item.dueAt);
          return (
            <Card style={styles.card}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{item.title}</Text>
              {item.description && <Text style={[styles.detail, { color: colors.textMuted }]}>{item.description}</Text>}
              <View style={styles.badges}>
                <Badge label={status?.label ?? item.status} tone={status?.tone} />
                {item.priority === "HIGH" && <Badge label="High priority" tone="warning" />}
              </View>
              {due && <Text style={[styles.detail, { color: colors.textMuted }]}>{due}</Text>}
              <View style={styles.actions}>
                {STATUSES.filter(({ value }) => value !== item.status).map(({ value }) => {
                  const saving = operation?.kind === "save" && operation.id === item.id && operation.status === value;
                  const label = statusActionLabel(value, item.status);
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityLabel={`${label}: ${item.title}`}
                      accessibilityState={{ disabled: Boolean(operation), busy: saving }}
                      disabled={Boolean(operation)}
                      onPress={() => void updateStatus(item, value)}
                      style={({ pressed }) => [
                        styles.button,
                        { backgroundColor: colors.primarySoft, opacity: pressed || (operation && !saving) ? 0.65 : 1 },
                      ]}
                    >
                      {saving ? <ActivityIndicator size="small" color={colors.primaryStrong} /> : (
                        <Text style={[styles.buttonText, { color: colors.primaryStrong }]}>{label}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg },
  heading: { flex: 1 },
  error: { marginHorizontal: space.lg, marginBottom: space.md },
  list: { flexGrow: 1, gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.xl },
  card: { gap: space.sm },
  title: { fontSize: 17, fontWeight: "800" },
  detail: { fontSize: 13, lineHeight: 19 },
  badges: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
  button: { borderRadius: radius.md, paddingHorizontal: space.md, minHeight: 44, justifyContent: "center" },
  buttonText: { fontSize: 13, fontWeight: "700" },
});

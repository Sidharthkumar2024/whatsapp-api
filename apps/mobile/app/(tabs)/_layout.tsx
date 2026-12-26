import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TabBar, type TabItem } from "../../src/components/kit/TabBar";
import { canViewAssignedAgentTasks } from "../../src/lib/agentTasks";
import { useAuth } from "../../src/store/auth";
import { usePalette } from "../../src/theme";

const CHATS: TabItem = { key: "inbox", label: "Chats", icon: "chatbubbles-outline", activeIcon: "chatbubbles" };
const TASKS: TabItem = { key: "tasks", label: "Tasks", icon: "checkbox-outline", activeIcon: "checkbox" };
const VANI: TabItem = { key: "assistant", label: "Vani", icon: "sparkles-outline", activeIcon: "sparkles" };
const CALLS: TabItem = { key: "whatsapp-calling", label: "Calls", icon: "call-outline", activeIcon: "call" };
const MORE: TabItem = { key: "workspace", label: "More", icon: "grid-outline", activeIcon: "grid" };

export default function TabsLayout() {
  const user = useAuth((state) => state.user);
  const insets = useSafeAreaInsets();
  const colors = usePalette();
  if (!user) return <Redirect href="/login" />;
  const items = [CHATS, ...(canViewAssignedAgentTasks(user) ? [TASKS] : []), VANI, CALLS, MORE];
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{ headerShown: false, animation: "fade", sceneStyle: { backgroundColor: colors.background } }}
      tabBar={({ state, navigation }) => {
        const current = state.routes[state.index].name;
        // Settings and history pages have their own Back button and belong to no tab.
        if (!items.some((item) => item.key === current)) return null;
        return <TabBar items={items} value={current} bottomInset={insets.bottom} onChange={(key) => navigation.navigate(key)} />;
      }}
    />
  );
}

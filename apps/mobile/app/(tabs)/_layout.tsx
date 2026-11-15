import { Redirect, Stack } from "expo-router";
import { useAuth } from "../../src/store/auth";

export default function TabsLayout() {
  const user = useAuth((state) => state.user);
  if (!user) return <Redirect href="/login" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

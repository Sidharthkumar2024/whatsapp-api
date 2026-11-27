import { useMemo, useState } from "react";
import type { EmojiMartData, Emoji } from "@emoji-mart/data";
import nativeData from "@emoji-mart/data/sets/15/native.json";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { radius, usePalette } from "../theme";

const { emojis, categories }: EmojiMartData = nativeData;
const categoryLabels: Record<string, string> = {
  people: "Smileys & people", nature: "Nature", foods: "Food", activity: "Activities",
  places: "Travel & places", objects: "Objects", symbols: "Symbols", flags: "Flags",
};

export function ComposerEmojiTray({ onPick }: { onPick: (emoji: string) => void }) {
  const colors = usePalette();
  const [category, setCategory] = useState(categories[0].id);
  const [query, setQuery] = useState("");
  const [variants, setVariants] = useState<Emoji | null>(null);
  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return categories.find((group) => group.id === category)?.emojis.map((id) => emojis[id]) ?? [];
    return Object.values(emojis).filter((emoji) => [emoji.name, ...emoji.keywords].some((word) => word.toLowerCase().includes(text)));
  }, [category, query]);

  return (
    <View style={[styles.tray, { backgroundColor: colors.elevated, borderTopColor: colors.border }]}>
      <TextInput
        accessibilityLabel="Search emojis"
        autoCapitalize="none"
        onChangeText={(value) => { setQuery(value); setVariants(null); }}
        placeholder="Search emojis"
        placeholderTextColor={colors.textMuted}
        style={[styles.search, { backgroundColor: colors.surfaceMuted, color: colors.text }]}
        value={query}
      />
      <View>
        <ScrollView contentContainerStyle={styles.categories} horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
          {categories.map((group) => (
            <Pressable
              key={group.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: group.id === category && !query }}
              onPress={() => { setCategory(group.id); setQuery(""); setVariants(null); }}
              style={[styles.category, { backgroundColor: group.id === category && !query ? colors.primarySoft : colors.surfaceMuted }]}
            >
              <Text style={[styles.categoryText, { color: colors.text }]}>{categoryLabels[group.id]}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {variants ? (
        <View style={styles.variants}>
          {variants.skins.map((skin, index) => (
            <Pressable
              key={skin.unified}
              accessibilityLabel={index ? `${variants.name}, skin tone ${index}` : variants.name}
              accessibilityRole="button"
              onPress={() => { onPick(skin.native); setVariants(null); }}
              style={styles.emojiButton}
            >
              <Text style={styles.emoji}>{skin.native}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <FlatList
        key={category}
        data={results}
        keyExtractor={(emoji) => emoji.id}
        numColumns={7}
        keyboardShouldPersistTaps="handled"
        style={styles.grid}
        ListEmptyComponent={<Text style={[styles.empty, { color: colors.textMuted }]}>No emojis match your search.</Text>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityLabel={`Insert ${item.name}`}
            accessibilityHint={item.skins.length > 1 ? "Touch and hold for skin tones" : undefined}
            accessibilityRole="button"
            onPress={() => { onPick(item.skins[0].native); setVariants(null); }}
            onLongPress={item.skins.length > 1 ? () => setVariants(item) : undefined}
            style={styles.emojiButton}
          >
            <Text style={styles.emoji}>{item.skins[0].native}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tray: { borderTopWidth: StyleSheet.hairlineWidth, gap: 6, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
  search: { minHeight: 38, borderRadius: radius.sm, paddingHorizontal: 10, fontSize: 13 },
  categories: { alignItems: "center", gap: 5 },
  category: { minHeight: 34, borderRadius: radius.pill, justifyContent: "center", paddingHorizontal: 10 },
  categoryText: { fontSize: 11, fontWeight: "700" },
  grid: { height: 116, flexGrow: 0 },
  variants: { flexDirection: "row", justifyContent: "center" },
  emojiButton: { width: "14.2857%", height: 42, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 24 },
  empty: { textAlign: "center", paddingVertical: 12 },
});

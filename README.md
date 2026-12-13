# bokyakuzenya-cpu

忘却前夜（スマホのカードバトル）の対人戦のルール engine・強い CPU・デッキ探索。

- 目的：①外部の対戦サイトで強い CPU と戦えるようにする ②CPU 同士の self-play で強いデッキ・面白いデッキを探す
- カードデータ：`docs/カードデータ.md`（ルール・全カードの効果文・用語）
- 設計：claude.ai の Project「忘却前夜:対人戦最強cpu」の `claude/設計メモ.md`。Neon E0（claude-context の relay、domain=bokyaku-cpu）と合意した組み立て
- 細かい仕様の確認はミューズが担当。未確定のルールは `src/engine/rules/formulas.ts` に閉じ込める

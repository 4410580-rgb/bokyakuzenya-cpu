# jobs/:重い計算を GitHub Actions ランナーで並べて回す(2026-12-14 18:4x F)

- `jobs/<名前>.json` を main に push すると `.github/workflows/batch.yml` が動く(追加・変更したファイルだけ)。結果は **results ブランチ**の `results/<名前>/<名前>.jsonl`(全部の台の出力をつないだ物)・`logs/`・`RUN.txt`
- 受け取り:`git fetch origin results && git show origin/results:results/<名前>/<名前>.jsonl > data/…`
- 中身:
  - `cmd`:1プロセスの命令。`{start}` `{n}` `{out}`(必ずこのファイルに書く)`{shard}` `{sub}` が埋まる
  - `shards`:台の数(同時に動くのは 20 台まで。1台 4 コアで、1台の中でコアの数だけプロセスを並べる)
  - `per`:1台が受け持つ数(台 s は `start + s*per` から `per` 個。それを台の中のプロセスに分ける)
  - `start`(省略で 0)・`procs`(1台のプロセス数。省略でコアの数)
- 1台は 350分で打ち切り。名前を変えずに同じファイルを直して push すると、同じ名前の結果は上書き
- 公開リポジトリなので GitHub Actions ランナーは無料。秘密(トークン・鍵)は jobs にもコードにも入れない

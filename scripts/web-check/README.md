# 対戦ページの動作確認(Playwright)

`npm run build:web` の後、`cp dist/index.html /tmp/v6.html` してから(スクリプトは `/home/claude/` 直下で動かしていた物。`exec(open('s_e2e2.py')...)` で共通部分を読むので、同じフォルダで実行する)。

- 通し試合(タップ・2回目タップ・上へドラッグで真ん中に止めて輪をタップ・手札へ戻してキャンセル):
  `python3 shot.py /tmp/v6.html e2e_l.png 800 450 s_e2e2.py`(横) / `… 390 760 s_e2e2.py`(縦=90度回転)
  最後に `END … {'tap': n, 'drag': n, 'cancel': n}` が出て、`NO-ACT`・`NOT-FIXED`・`Error` が無ければ合格(選択肢のモーダルが開いた時の NO-ACT は正常)
- 山札から選ぶモーダル(選ぶ→金枠・状態説明・カードを隠す・隠している間に手札を読む・確認):`s_pick3.py`
- 対象ありのカードを上げて真ん中で止める:`s_arm.py`(`arm.png` に撮る)
- 使えないカード・相手の番に押して読む:`s_peek.py`
- フォントの読み込みの失敗(`ERR_FAILED`)はサンドボックスのせいで無視してよい

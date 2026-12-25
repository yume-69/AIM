# AIM

Unity製のエイム練習ゲーム（1プレイ60秒）。

## 起動

1. Unity Hub の「Add project from disk」でこのフォルダを選ぶ（Unity 6.0 LTS 想定。別の 6000.0.x でも可）
2. エディタ上部の再生ボタンを押す（シーンの準備は不要）

`InvalidOperationException`（Input 関連）が出る場合は、
Project Settings > Player > Active Input Handling を **Both** にしてください。

## モード

| モード | 内容 | 得点 |
|---|---|---|
| Gridshot | 同時に出る3つの的を素早く撃つ | 命中 +100 / ミス -50 |
| Flick | 1.5秒で消える小さい的を狙う | 命中 +100〜200（速いほど高い） / ミス -50 |
| Tracking | 動く的に照準を合わせ続ける | 捉えている間 1秒 +1000 |

操作：マウスで視点、左クリックで射撃、Esc で一時停止。
感度・視野角・照準・音量はメニューで変更でき、自己ベストとともに保存されます。
感度は VALORANT の数値を目安にしていますが、環境によりずれることがあります。

## 構成

- `Assets/Scripts/AimSession.cs`：ルールと成績。難易度の数値は先頭の定数で調整
- `Assets/Scripts/AimGame.cs`：入力・画面・3D空間・音

# AIM

Unity製のエイム練習ゲーム（1プレイ60秒、Rhythmのみ約32秒）。

## 起動

1. Unity Hub の「Add project from disk」でこのフォルダを選ぶ（Unity 6.0 LTS 想定。別の 6000.0.x でも可）
2. エディタ上部の再生ボタンを押す（シーンの準備は不要）

`InvalidOperationException`（Input 関連）が出る場合は、
Project Settings > Player > Active Input Handling を **Both** にしてください。

## モード

メニュー上部のボタンで「エイム練習」（Gridshot / Flick / Tracking）と「リズムゲーム」（Rhythm）を切り替えます。
最後に開いていた側は次回も保持されます。

| モード | 内容 | 得点 |
|---|---|---|
| Gridshot | 同時に出る3つの的を素早く撃つ | 命中 +100 / ミス -50 |
| Flick | 1.5秒で消える小さい的を狙う | 命中 +100〜200（速いほど高い） / ミス -50 |
| Tracking | 動く的に照準を合わせ続ける | 捉えている間 1秒 +1000 |
| Rhythm（試作） | お手本の場所とリズムを覚え、次の小節で撃ち返す | Perfect +100 / Good +50 / 拍外れ -50 |

操作：マウスで視点、左クリックで射撃、Esc で一時停止。
感度・視野角・照準・音量はメニューで変更でき、自己ベストとともに保存されます。
感度は VALORANT の数値を目安にしていますが、環境によりずれることがあります。

## Rhythmモード

3つの穴からキャラが顔を出すので、「ハイ！」の後に同じ場所を同じリズムで撃ちます。
最初の2回だけ、まねっこ中も次の場所がうっすら表示されます。

音とずれて感じる場合は、結果画面の「このズレを補正する」を押すか、リズムゲーム側メニューの「音の遅れ」を調整してください。
Bluetoothイヤホンなど遅れが大きい機器では「遅い」ばかり出るので、先に「音の遅れ」を増やします。

### イラストの差し替え

`Assets/Resources/Characters/` に次の名前の透過PNGを置くと、仮の顔と入れ替わります（一部だけでも可）。

| ファイル名 | 使う場面 |
|---|---|
| `target_normal.png` | 的：最初の2回のヒント表示 |
| `target_call.png` | 的：お手本で顔を出す |
| `target_hit.png` | 的：撃たれた瞬間 |
| `target_pose.png` | 的：1回分すべて成功したときの決めポーズ |
| `navi_normal.png` | ナビ：プレイ中 |
| `navi_call.png` | ナビ：お手本の合図 |
| `navi_combo.png` | ナビ：10コンボごとのカットイン |
| `navi_happy.png` / `navi_even.png` / `navi_sad.png` | ナビ：結果（ハイレベル / 平凡 / やり直し） |
| `navi_best.png` | ナビ：自己ベスト更新 |

的は正方形（512×512px目安）で、絵を中央の円いっぱいに描くと当たり判定と合います。

## 構成

- `Assets/Scripts/AimSession.cs`：ルールと成績。難易度の数値は先頭の定数で調整
- `Assets/Scripts/AimGame.cs`：入力・画面・3D空間・音
- `Assets/Scripts/RhythmSession.cs`：Rhythmの譜面（`Chart`）・判定・成績
- `Assets/Scripts/RhythmMusic.cs`：仮の音楽
- `Assets/Scripts/AimGame.Rhythm.cs`：Rhythmの進行と表示
- `Assets/Scripts/CharacterArt.cs`：キャラ画像の読み込みと仮の顔

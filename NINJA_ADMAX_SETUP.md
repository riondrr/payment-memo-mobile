# 引落メモの忍者AdMax設定

一覧とカレンダーの共通末尾に、320×50のインライン広告を1枠だけ配置します。
月変更や画面切り替え、アプリ復帰では再取得しません。

## 公開前の確認

1. メールアドレスで忍者AdMaxにログインし、広告枠ID `1248999`（引落メモ_スマホ下部_320x50、SP 320×50）を開きます。サイトURLは `https://payment-memo-mobile.pages.dev/` です。
2. 「広告枠設定」で「オーバーレイ広告を表示する」と「自動リサイズをする」をオフにし、「アダルト・出会い等の広告を表示しない」はオンのまま「更新する」を押します。再度開いて保存結果を確認します。[スマホインライン広告の設定](https://www.ninja.co.jp/admax/help/manual/10494/)も参照してください。
3. 「広告タグ」で下記の非同期タグを照合します。[app-config.js](app-config.js) の `ninjaAdMaxBannerId` には `data-admax-id` の32桁の値を設定します。広告を止めるには `webAdsEnabled` を `false` にするか、タグのIDを空にします。
4. 同じアカウントから取得した [ads.txt](ads.txt) の先頭行が `adm.shinobi.jp,234234,DIRECT` であることを確認します。更新時は[公式の設置手順](https://www.ninja.co.jp/admax/help/manual/12162/)に沿って発行された内容をそのまま保存します。

```html
<!-- admax -->
<div class="admax-ads" data-admax-id="997754c156923bebb28f7dd863bf3319" style="display:inline-block;"></div>
<script type="text/javascript">(admaxads = window.admaxads || []).push({admax_id: "997754c156923bebb28f7dd863bf3319",type: "banner"});</script>
<script type="text/javascript" charset="utf-8" src="https://adm.shinobi.jp/st/t.js" async></script>
<!-- admax -->
```

## 読み込みと表示の条件

- [index.html](index.html) は支払い画面の初期化後、発行された[非同期タグ](https://www.ninja.co.jp/admax/help/faq/12281/)と同じ順序で表示枠を作成し、キューに登録してから共通スクリプトを一度だけ読み込みます。追加のタグを貼る必要はありません。
- 起動時と出力時の両方で本番の `/` または `/index.html` と完全一致する場合だけ実広告を読み込みます。クエリやフラグメントの付いた認証URL、LAN、プレビュー環境は対象外です。本番URLを移転するときは `index.html` の `adOrigin` も見直します。
- 起動時にオフラインか、有効幅が320px未満の場合は読み込みを見送ります。その場合は条件が整ってから再読み込みしてください。読み込み済みの広告は幅や接続状態の変化に合わせて表示を切り替えます。
- 表示可能な320×50の画像またはiframeが現れたときだけ、上部の間隔と「広告」ラベルを表示します。外部iframeが正常なサイズを保ったまま空白を返す場合は、親ページから判別できません。

## ローカル検証

通常のローカルサーバーやプレビューでは、URLの末尾に `?ad=mock` を付けると模擬広告を表示できます。例として `http://localhost:4173/?ad=mock` が使えます。通常のアプリと保存先・同期設定を共有するため、データ編集を伴う検証には下記の専用テストを使います。

```sh
node --test tests/*.test.js
node tests/web-ads.browser.js
```

2つ目のコマンドが表示するローカルURLをChromeで開き、検証結果が `PASS` になることを確認します。専用サーバーは一時ポートで起動し、非同期タグの読み込み先をローカルの模擬スクリプトに差し替え、外部通信を遮断します。終了時はターミナルで Ctrl+C を押します。

## 公開時の確認

- [本番のads.txt](https://payment-memo-mobile.pages.dev/ads.txt) がHTTP 200、`text/plain` で返り、発行内容と一致することを確認します。
- iPhoneのSafariとホーム画面のPWAで、一覧とカレンダーの末尾、画面の回転、金額入力、アドレスバーの伸縮、復帰と再読み込みを確認します。更新後のキャッシュ名は [sw.js](sw.js) にあります。
- スマホ向けの広告はスマホで確認します。実広告はクリックせず、管理画面の「広告枠一覧」で配信状況を確認します。

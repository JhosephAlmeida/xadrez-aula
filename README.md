# Xadrez Aula

Um jogo de xadrez enxuto feito para jogar com um amigo e ensinar durante a partida. Funciona direto no navegador, sem precisar criar conta para jogar: você cria a sala, manda o link e os dois já entram.

## O que tem nesta versão

- **Regras completas** (`chess.js` + `@lichess-org/chessground`), incluindo roque, *en passant*, xeque, mate e promoção de peão.
- **Setas e círculos** com o botão direito do mouse, aparecendo pros dois.
- **Caneta livre** por cima do tabuleiro, com 4 cores, desfazer traço e limpar tudo — alinhada automaticamente mesmo com o tabuleiro virado para pretas.
- **Modo "Pausar para explicar"**: congela a partida oficial, permite voltar lances e testar variações ("e se você jogasse aqui?") sem estragar o jogo, e devolve os dois ao lance oficial com um clique.
- **Desfazer lance** e histórico clicável.
- **Modo teste local automático**: enquanto o Firebase não estiver preenchido, funciona entre duas abas do mesmo navegador.

## 1. Testar no seu PC agora

No terminal, dentro desta pasta:

```bash
node server.js
```

Abra `http://localhost:3000`, crie uma sala e clique em **Abrir aba do aluno** para ver os dois lados lado a lado.

## 2. Ligar o modo online grátis (Firebase, 3 minutos)

1. Acesse [console.firebase.google.com](https://console.firebase.google.com) com sua conta Google e crie um projeto (sem cartão).
2. No menu lateral, vá em **Build → Realtime Database → Criar banco de dados** (escolha uma região próxima, como `us-central1` ou `southamerica-east1`).
3. Na aba **Regras** do Realtime Database, cole isto e clique em **Publicar**:

```json
{
  "rules": {
    "rooms": {
      ".read": false,
      ".write": false,
      "$roomId": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```

Assim ninguém consegue listar todas as salas; só quem tem o código do link lê e escreve naquela sala.

4. Vá em **Configurações do projeto** (engrenagem) → **Seus aplicativos** → ícone **Web (`</>`)**, registre o app e copie o objeto `firebaseConfig`.
5. Cole esse objeto em `DEFAULT_FIREBASE_CONFIG` no arquivo `firebase-config.js` (para funcionar para todo mundo no GitHub Pages), ou clique em **Configurar Firebase** na tela inicial do app para testar direto no seu navegador.

## 3. Publicar no GitHub Pages

1. Crie um repositório público novo na sua conta `JhosephAlmeida` (ex.: `xadrez-aula`).
2. Suba os arquivos desta pasta (não precisa de build; `index.html` já está pronto na raiz).
3. No repositório, vá em **Settings → Pages → Branch: `main` / `(root)`** e salve.
4. O site entra no ar em poucos minutos em `https://jhosephalmeida.github.io/xadrez-aula/`.

# ARENA BRASIL — v1.6

Jogo de sobrevivência narrativo brasileiro para navegador, feito com **Angular 20 + TypeScript**. Funciona offline depois de publicado ou carregado localmente. Sem IA, backend e login.

## Jogar online

**https://orander.github.io/Arena-Brasil/**

## Iniciar no Windows

1. Entre na pasta do projeto (onde está `package.json`).
2. Execute:

```powershell
npm.cmd install
npm.cmd start
```

3. Abra http://localhost:4200.

## Build e testes

```powershell
npm.cmd run build
npm.cmd run test:simulation
```

`test:simulation` executa 300 partidas com escolhas simuladas, verificando existência de um vencedor, integridade das alianças e a ausência de decisões dirigidas a personagens eliminados.

## Novidades v1.6

- **Modo de leitura dos boletins:** *Essencial* (padrão) pausa só no que envolve você, seu parceiro e nos grandes marcos da edição; *Direto* pausa apenas na sua história; *Completo* mantém o modo clássico. Uma partida caiu de ~150 confirmações para ~45 no modo Essencial — nada se perde, tudo continua no feed. Dá para trocar o modo durante a partida.
- **Pular rotina:** botão que envia para o feed os boletins da fila que não envolvem você.
- **Atalhos de teclado:** Enter/Espaço confirmam boletins e pulam a abertura, 1–5 escolhem opções, P pausa, M silencia; nos desafios, Espaço/Enter param o golpe de precisão e 1–9 marcam o jogo da velha.
- **Compartilhar resultado:** resumo da partida (colocação, eliminações, conquistas e link) pelo compartilhamento nativo do celular ou copiado para a área de transferência.
- **Preferências lembradas:** nome, estado, sexo, modo de leitura e áudio ficam salvos no navegador.
- **Correções:** a colocação final agora é a real (antes, toda derrota aparecia como 2º lugar); o anúncio do vencedor não sai mais duplicado; textos de encontro respeitam o gênero da competidora ou competidor; apagar o histórico usa confirmação na própria tela, sem caixa de diálogo do navegador.
- **Publicação:** favicon, metadados para compartilhamento, build relativo (`npm run build:pages`) e deploy automático no GitHub Pages a cada push na `main`.

## Novidades v1.5

- **Alianças e decisões coletivas:** quando o grupo encontra rivais, o jogador pode sugerir recuo, emboscada ou manutenção da posição. Aliados continuam autônomos. A força dos grupos influencia combates entre NPCs e confrontos com o jogador.
- **Incidentes de arena:** incêndios e inundações afetam a condição física e deslocam alianças completas; entregas disputadas fornecem recursos. O mapa assinala temporariamente os setores atingidos.
- **Memória, rivalidade e vingança:** o responsável pela eliminação do parceiro se torna rival; encontros posteriores podem levar a um confronto. A conclusão da rivalidade altera popularidade e conquista.
- **Última fase:** aviso especial quando restam cinco sobreviventes, com trilha de clímax, fechamento gradual e combate decisivo.
- **Equipamentos no combate:** estratégia adicional que utiliza faca, bastão, corda ou mochila, com efeito concreto no cálculo; ferramentas improvisadas são consumidas.
- **Recordes:** histórico local das últimas 30 partidas, com vencedor, colocação, eliminações, popularidade e salvamentos. Os dados ficam somente no navegador (localStorage); botão para apagar.
- **Público e patrocinadores:** reações em eventos marcantes no mapa e no feed; popularidade altera o nível dos presentes. Contagem de patrocínios no resultado final.

## Mantido da v1.3

- 54 participantes, personalidades, cinco atributos, seleção de estado e parceiro leal.
- Abertura musical original, música ambiente, música de combate e aviso de eliminação; controles de áudio.
- Parceiro pode ser protegido ou salvar você, e a morte dele gera alerta prioritário.
- Minigames opcionais: reflexo, jogo da velha e precisão no combate; também no confronto final.
- Mapa tático permanente, feed de acontecimentos com confirmação individual, modo espectador.
- Layout responsivo com botões adequados ao uso por toque em celular.

## Observações

O relógio de simulação é rápido, mas o tempo de leitura dos boletins e os minigames opcionais podem levar a partida a ultrapassar dez minutos. As histórias são aleatórias, não idênticas a cada execução.

O build Angular completo e os testes são executados automaticamente no GitHub Actions antes de cada publicação.

## Melhorias v1.5
Conversas e trocas de equipamentos; decisões por bioma; negociações entre grupos; apelidos e histórico dos NPCs; acampamentos; informações compartilhadas; durabilidade; recordes por estado; eventos raros; cerimônia final e músicas de vitória/derrota.

### Testes incluídos

```powershell
npm.cmd test            # simulação (300 partidas) + sistemas v1.5 + verificações v1.6
npm.cmd run build
```

O mapa mostra posições de transmissão, enquanto os dados descobertos pelos personagens ficam registrados em suas fichas. Itens têm usos limitados, inclusive quando trocados. Os recordes são locais e podem ser apagados pelo próprio jogador.

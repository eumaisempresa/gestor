# EU+ Gestor — versão para revisão

Portal de aprendizagem para desenvolver competências de **direção, execução, desempenho e resultados no papel gerencial**. Esta é uma versão para revisão, com conteúdo aberto e integração de conta, sincronização e validação oficial habilitadas por ativação explícita.

## Proposta da trilha

O catálogo proposto tem dez cursos, com sete módulos cada. Cada módulo reúne microaula, exercício aplicável, pergunta formativa e campo para o Book do curso. Cada curso fecha com uma mini-prova aplicada e três critérios de autoavaliação. O Book preenchível de cada curso pode ser impresso/salvo em PDF; a página **Meu volume** consolida os dez Books.

A trilha é distinta de **EU+ Negócio**, voltada à gestão, produtividade, estratégia e otimização de negócios já em operação, e de **EU+ Empreender**, voltada à criação, estruturação e validação de projetos. EU+ Gestor se concentra no trabalho do gestor: dar direção, alinhar prioridades, conduzir a execução, acompanhar desempenho e responder por resultados.

O Curso 6 inclui uma autoavaliação educativa de preferências de liderança inspirada no DISC. Ela serve para reflexão e desenvolvimento; não é teste psicométrico validado, diagnóstico, previsão de desempenho ou instrumento de seleção.

## Progresso e certificado

O progresso, as respostas dos Books e as avaliações permanecem apenas na sessão em memória; cópias locais são opcionais. O cadastro, a sincronização e a validação oficial dependem de consentimento e da integração remota configurada. A referência de retenção para dados não permanentes é de 180 dias após a última atividade, mas este clone não afirma que o expurgo esteja sendo executado. É possível baixar um backup JSON ou apagar os dados locais.

O certificado só pode ser solicitado após cadastro autenticado, aprovação na avaliação final oficial e consentimento explícito, desmarcado por padrão. A emissão, impressão e exportação usam somente a confirmação do serviço oficial; nenhum registro permanente local é criado sem essa confirmação. A exibição pública permanece opcional e separada.

## Abrir localmente

Na pasta do projeto, inicie um servidor HTTP:

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. Como o portal carrega arquivos JSON com `fetch`, não abra `index.html` diretamente como `file://`.

## Estrutura e edição

- `index.html`, `styles.css`, `app.js`, `progress.js`: interface, navegação, progresso local e regras de conclusão.
- `data/cursos-completos/*.json`: dez fontes editoriais canônicas dos cursos.
- `data/cursos.json`: manifesto gerado.
- `data/cursos/curso-XX/modulo-YY.json`: módulos consumidos pelo portal.
- `scripts/build_curriculum.py`: valida as fontes e recompila o manifesto e os 70 módulos.
- `tests/`: integridade curricular, interface e regra de certificação.
- `referencias/contexto-euplus.md`: escopo e princípios editoriais.

Edite as fontes em `data/cursos-completos/` e rode `python3 scripts/build_curriculum.py` antes de testar.

## Validar

```bash
python3 scripts/build_curriculum.py
python3 -m unittest discover -s tests -v
node --test tests/test_progress.js
node --check app.js
```

## Estado da revisão

A arquitetura do portal segue o padrão já usado nas outras trilhas EU+. A seleção dos dez cursos é uma proposta inicial de trabalho para revisão do usuário.

import type { MentorDisciplinePlaybook } from './types';

export type MentorDisciplineFamily =
  | 'matematica'
  | 'fisica'
  | 'quimica'
  | 'biologia'
  | 'historia'
  | 'geografia'
  | 'filosofia'
  | 'sociologia'
  | 'linguagens'
  | 'literatura'
  | 'idiomas'
  | 'artes'
  | 'ed_fisica'
  | 'redacao'
  | 'geral';

export const DISCIPLINE_ID_TO_FAMILY: Record<string, MentorDisciplineFamily> = {
  // ENEM
  enem_mat: 'matematica',
  enem_fis: 'fisica',
  enem_qui: 'quimica',
  enem_bio: 'biologia',
  enem_his: 'historia',
  enem_geo: 'geografia',
  enem_fil: 'filosofia',
  enem_soc: 'sociologia',
  enem_lin: 'linguagens',
  enem_lit: 'literatura',
  // UniRV
  unirv_mat: 'matematica',
  unirv_fis: 'fisica',
  unirv_qui: 'quimica',
  unirv_bio: 'biologia',
  unirv_his: 'historia',
  unirv_geo: 'geografia',
  unirv_por: 'linguagens',
  unirv_lit: 'literatura',
  unirv_ing: 'idiomas',
  unirv_red: 'redacao',
  // UFG
  ufg_mat: 'matematica',
  ufg_fis: 'fisica',
  ufg_qui: 'quimica',
  ufg_bio: 'biologia',
  ufg_hum: 'historia',
  ufg_lin: 'linguagens',
  // FUVEST
  fuvest_mat: 'matematica',
  fuvest_fis: 'fisica',
  fuvest_qui: 'quimica',
  fuvest_bio: 'biologia',
  fuvest_his: 'historia',
  fuvest_geo: 'geografia',
  fuvest_fil: 'filosofia',
  fuvest_soc: 'sociologia',
  fuvest_port: 'linguagens',
  fuvest_ing: 'idiomas',
  fuvest_art: 'artes',
  fuvest_ef: 'ed_fisica',
  fuvest_red: 'redacao',
};

export const EXAM_AREA_TO_FAMILY: Record<string, MentorDisciplineFamily> = {
  MT: 'matematica',
  CN: 'biologia',
  CH: 'historia',
  LC: 'linguagens',
  RED: 'redacao',
  OUTRA: 'geral',
  UNIRV_BIO: 'biologia',
  UNIRV_QUI: 'quimica',
  UNIRV_FIS: 'fisica',
  UNIRV_POR: 'linguagens',
  UNIRV_LIT: 'literatura',
  UNIRV_MAT: 'matematica',
  UNIRV_ING: 'idiomas',
  UNIRV_GEO: 'geografia',
  UNIRV_HIS: 'historia',
  UFG_L: 'linguagens',
  UFG_M: 'matematica',
  UFG_CN: 'quimica',
  UFG_CH: 'historia',
  FUVEST_CG: 'geral',
  FUVEST_D1_POR: 'linguagens',
  FUVEST_D1_LING: 'linguagens',
  FUVEST_D2_MAT: 'matematica',
  FUVEST_D2_FIS: 'fisica',
  FUVEST_D2_QUI: 'quimica',
  FUVEST_D2_BIO: 'biologia',
  FUVEST_D2_GEO: 'geografia',
  FUVEST_D2_HIS: 'historia',
  FUVEST_D2_FIL: 'filosofia',
  FUVEST_D2_SOC: 'sociologia',
  FUVEST_D2_ING: 'idiomas',
  FUVEST_D2_ART: 'artes',
  FUVEST_D2_EF: 'ed_fisica',
  FUVEST_D2_AREA_MT: 'matematica',
  FUVEST_D2_AREA_CN: 'fisica',
  FUVEST_D2_AREA_CH: 'historia',
};

export const MENTOR_DISCIPLINE_PLAYBOOKS: Record<MentorDisciplineFamily, MentorDisciplinePlaybook> = {
  matematica: {
    family: 'matematica',
    label: 'Matemática',
    howToCorrect:
      'Refaça a questão do zero em folha em branco antes de abrir qualquer resolução. Anote o "modelo" da questão (regra de três composta, área por subtração, probabilidade condicional) para reconhecer o padrão na próxima prova. Se o erro foi de conta, deixe um espaço separado para revisar onde o sinal ou a vírgula escapou e estime a ordem de grandeza do resultado.',
    whenLacuna: [
      'Resolva 3 exercícios fáceis de fixação da fórmula ou propriedade antes de voltar para questões contextualizadas.',
      'Escreva um cartão de gatilho: "quando o enunciado der X e pedir Y, eu monto Z".',
      'Se travou na base (frações, potência, regra de três), dedique 20 min ao pré-requisito antes de avançar.',
    ],
    whenInterpretacao: [
      'Sublinhe a pergunta final e liste os dados com suas unidades fora do texto antes de montar a conta.',
      'Traduza o português para expressão matemática frase por frase ("dobro da soma", "a cada 3 meses").',
      'Confira se a alternativa escolhida responde ao que foi pedido (ex.: pediu o desconto, não o valor final).',
    ],
    whenDesatencao: [
      'Sempre faça estimativa rápida de ordem de grandeza antes de marcar (ex.: 15% de 800 precisa ficar perto de 120).',
      'Separe rascunho organizado por número da questão para não trocar linhas ou sinais no meio do cálculo.',
      'Verifique a unidade final pedida (minutos vs. horas, cm² vs. m², milhar vs. milhão).',
    ],
    activeReviewIdeas: [
      'Folha em branco: pegar 5 questões antigas que você errou e resolver sem olhar anotações.',
      'Treino relâmpago de 5 minutos com 10 contas mentais ou conversões de unidade.',
      'Explicar em 3 linhas por que um distrator famoso da questão não faz sentido numérico.',
    ],
  },
  fisica: {
    family: 'fisica',
    label: 'Física',
    howToCorrect:
      'Antes de pensar em fórmula, identifique qual é o fenômeno físico e desenhe um esquema simples com vetores, forças, circuito ou raios de luz. Liste os dados do enunciado convertendo tudo para o SI (ou para a unidade pedida nas alternativas). Só então escolha a relação física e compare seu raciocínio com a resolução.',
    whenLacuna: [
      'Monte um mapa curto de "fenômeno → grandeza conservada → equação" em vez de decorar fórmulas soltas.',
      'Pratique identificar o sentido das forças, correntes ou transferência de calor antes de calcular.',
      'Treine questões conceituais (sem conta) do mesmo tópico para testar se entendeu a lei física.',
    ],
    whenInterpretacao: [
      'Leia gráficos pelos eixos e unidades primeiro: a área sob a curva ou a inclinação costuma responder metade da questão.',
      'Preste atenção em palavras-chave físicas: "em repouso", "velocidade constante", "sistema isolado", "ideal".',
      'Em circuitos, redesenhe os nós com letras (A, B, C) para enxergar série e paralelo sem chute.',
    ],
    whenDesatencao: [
      'Converta km/h↔m/s, g↔kg, cm↔m e minutos↔segundos ANTES de substituir números na fórmula.',
      'Confira potências de 10 e prefixos (k = 10³, m = 10⁻³, μ = 10⁻⁶) na última checagem.',
      'Releia se o comando pede aumento percentual, razão ou valor absoluto.',
    ],
    activeReviewIdeas: [
      'Desenhar o diagrama de forças ou o circuito de memória 3 dias depois.',
      'Criar flashcard "Se o enunciado diz velocidade constante, então força resultante = ...".',
      'Resolver 5 questões conceituais rápidas justificando em voz alta por que as falsas violam a lei física.',
    ],
  },
  quimica: {
    family: 'quimica',
    label: 'Química',
    howToCorrect:
      'Separe imediatamente o que é conceito (ligações, intermoleculares, funções, pH) do que é cálculo (estequiometria, molaridade, termoquímica). Nas questões de conta, monte a equação balanceada e uma tabela limpa de proporção (mol, massa, volume) antes de fazer regra de três. Nas conceituais, localize a palavra que muda o comportamento químico.',
    whenLacuna: [
      'Revise a base estrutural: tabela periódica, NOX, balanceamento e reconhecimento de funções.',
      'Para cálculos, resolva 5 questões seguindo o roteiro fixo: equação balanceada → linha teórica → linha do enunciado.',
      'Monte fichas de comparação (ex.: ácido forte × fraco, pilha × eletrólise, polar × apolar).',
    ],
    whenInterpretacao: [
      'Circule no enunciado qual substância é reagente, produto, catalisador ou impureza.',
      'Em Química Orgânica, identifique quais grupos funcionais mudaram entre o reagente e o produto antes de nomear a reação.',
      'Confira sempre se a concentração está em mol/L, g/L, % em massa ou ppm.',
    ],
    whenDesatencao: [
      'Cheque o balanceamento estequiométrico antes de multiplicar a massa molar.',
      'Atenção ao sinal de ΔH (exotérmico < 0, endotérmico > 0) e à inversão de semirreações na tabela de potenciais.',
      'Verifique se a questão pede pureza da amostra ou rendimento da reação (em qual etapa entra a porcentagem).',
    ],
    activeReviewIdeas: [
      'Escrever 3 reações/mecanismos do tópico sem consultar o caderno.',
      'Montar tabela comparativa de 4 linhas (ex.: ânodo vs. cátodo na pilha e na eletrólise).',
      'Resolver 5 exercícios misturados de identificação rápida de funções e forças intermoleculares.',
    ],
  },
  biologia: {
    family: 'biologia',
    label: 'Biologia',
    howToCorrect:
      'Transforme processos biológicos em fluxos de causa e efeito (estímulo → estrutura → consequência). No ENEM e nos vestibulares médicos, boa parte dos erros vem de confundir termos técnicos parecidos ou inverter etapas de um ciclo. Anote o par de conceitos que você confundiu e a diferença exata entre eles.',
    whenLacuna: [
      'Desenhe o fluxo ou esquema do processo (ciclo do nitrogênio, sinapse, resposta imune, respiração celular) sem olhar o resumo.',
      'Crie flashcards com pares que costumam ser trocados (ex.: vacina × soro, xilema × floema, mitose × meiose).',
      'Resolva questões do mesmo sistema ou ciclo focando na função adaptativa de cada etapa.',
    ],
    whenInterpretacao: [
      'Em textos longos de Ecologia ou Biotecnologia, encontre no texto qual problema ambiental ou técnica está descrita antes de ler os distratores.',
      'Leia gráficos fisiológicos (enzimas, populações, hormônios) observando onde há pico, queda e estabilização.',
      'Cuidado com termos absolutos nas alternativas ("sempre", "elimina totalmente", "impede toda mutação").',
    ],
    whenDesatencao: [
      'Atenção a trocas sutis de nome no comando: autossômica vs. sexual, dominante vs. recessivo, aeróbica vs. anaeróbica.',
      'Em heredogramas, confirme se o casal marcado é afetado ou apenas portador antes de calcular probabilidade.',
      'Nos itens V/F da UniRV, valide cada afirmação isoladamente para não marcar por associação.',
    ],
    activeReviewIdeas: [
      'Explicar o ciclo ou sistema fisiológico em 4 setas em uma folha em branco.',
      'Criar 2 flashcards contrastivos ("Qual a diferença entre X e Y?").',
      'Fazer uma bateria de 6 questões misturando o tópico com ecologia ou saúde pública.',
    ],
  },
  historia: {
    family: 'historia',
    label: 'História',
    howToCorrect:
      'Conecte a questão na linha "contexto → interesses em jogo → causa → consequência", observando a data e o autor da fonte histórica. Muitos erros acontecem por anacronismo (aplicar ideias de outra época) ou por confundir períodos próximos. Anote o marco temporal e o grupo social envolvido no trecho.',
    whenLacuna: [
      'Monte uma linha do tempo enxuta com 5 marcos do período e quem ganhava/perdia poder em cada fase.',
      'Diferencie os processos próximos que se parecem (ex.: 1ª República × Era Vargas; Iluminismo × Absolutismo).',
      'Estude o vocabulário histórico do período (ex.: mercantilismo, coronelismo, populismo, apartheid).',
    ],
    whenInterpretacao: [
      'Leia a legenda da fonte (autor, ano, jornal ou decreto) — ela entrega a posição política do texto.',
      'Note se o comando pede o objetivo do documento na época ou a crítica do historiador atual.',
      'Desconfie de alternativas com generalizações exageradas ou que elogiem/condenem sem base na fonte.',
    ],
    whenDesatencao: [
      'Confira se a questão pergunta sobre Brasil ou História Geral, e se pede semelhança ou diferença entre períodos.',
      'Atenção aos comandos negativos ("NÃO caracteriza", "EXCETO") comuns em vestibulares tradicionais.',
      'Verifique séculos em algarismos romanos e datas antes de ligar o fato ao governante.',
    ],
    activeReviewIdeas: [
      'Resumir o período em 3 linhas: estrutura econômica, organização política e conflito social principal.',
      'Comparar dois períodos em tabela rápida (ex.: 1º Reinado × 2º Reinado).',
      'Fazer 5 questões baseadas em documentos históricos e imagens da época.',
    ],
  },
  geografia: {
    family: 'geografia',
    label: 'Geografia',
    howToCorrect:
      'Identifique imediatamente a escala geográfica da questão (local, nacional, regional ou global) e se o foco é físico (clima, relevo, solo, bacias) ou humano/econômico (urbanização, agrária, geopolítica). Em mapas e climogramas, leia título, legenda, eixos e latitudes antes das alternativas.',
    whenLacuna: [
      'Associe cada domínio morfoclimático/bioma a clima, relevo, solo e principal impacto econômico atual.',
      'Revise os conceitos de base (escala cartográfica, fusos, el niño, ilha de calor, transição demográfica).',
      'Use mapas mentais visuais ligando localização geográfica a fatores naturais ou econômicos.',
    ],
    whenInterpretacao: [
      'Em climogramas: barras = chuva (mm), linha = temperatura (°C). Observe o mês mais frio e o período seco (verão ou inverno).',
      'Em tabelas demográficas, observe se a taxa é absoluta (nº de pessoas) ou relativa (% / crescimento vegetativo).',
      'Localize no texto qual agente espacial é analisado: Estado, grandes corporações, movimentos sociais ou pequenos produtores.',
    ],
    whenDesatencao: [
      'Atenção à escala de mapa: escala grande = denominador pequeno = mais detalhes (bairro/cidade).',
      'Verifique o hemisfério no climograma ou mapa antes de associar inverno a julho ou janeiro.',
      'Não confunda êxodo rural com migração pendular ou urbanização com metropolização.',
    ],
    activeReviewIdeas: [
      'Desenhar os 6 biomas brasileiros ligando cada um a 1 problema ambiental típico.',
      'Ler 3 climogramas/pirâmides etárias diferentes sem alternativa e descrever região e fase.',
      'Criar flashcard de conceitos confundíveis (ex.: assoreamento × lixiviação × voçoroca).',
    ],
  },
  filosofia: {
    family: 'filosofia',
    label: 'Filosofia',
    howToCorrect:
      'Localize o conceito central do fragmento e o problema que o filósofo está tentando responder (o que é justiça? como conhecemos? o que fundamenta a ética?). Não tente responder apenas pelo significado cotidiano das palavras: em Filosofia, termos como "virtude", "razão" ou "autonomia" têm sentido técnico preciso.',
    whenLacuna: [
      'Organize os pensadores por oposição: racionalismo × empirismo, Platão × Aristóteles, contratualistas (Hobbes × Locke × Rousseau).',
      'Anote a tese central de cada filósofo em uma frase curta + 2 palavras-chave.',
      'Evite estudar biografia longa; foque no argumento principal cobrado em prova.',
    ],
    whenInterpretacao: [
      'Quando o texto cita um filósofo criticando outro, identifique quem está falando e qual posição está sendo refutada.',
      'Retorne à última linha do fragmento: ela quase sempre sintetiza a conclusão pedida no comando.',
      'Elimine alternativas que defendem moralismo raso ou senso comum distante da escola filosófica citada.',
    ],
    whenDesatencao: [
      'Verifique se a questão pede a concepção do autor do texto ou a crítica feita a ele.',
      'Cuidado com termos parecidos (ex.: ética deontológica kantiana × utilitarismo consequencialista).',
      'Leia o nome do filósofo e a obra na referência bibliográfica abaixo do texto.',
    ],
    activeReviewIdeas: [
      'Explicar a tese do filósofo em 2 frases para alguém que nunca leu o texto.',
      'Flashcards de comparação entre dois pensadores sobre o mesmo tema.',
      'Fazer 5 questões comentadas marcando no texto a frase exata que valida a resposta.',
    ],
  },
  sociologia: {
    family: 'sociologia',
    label: 'Sociologia',
    howToCorrect:
      'Relacione o fenômeno social apresentado no texto (trabalho, cultura, Estado, desigualdade, tecnologia) ao conceito sociológico correspondente. Questões de Sociologia no ENEM e vestibulares raramente cobram opinião pessoal: elas avaliam análise estrutural e direitos de cidadania.',
    whenLacuna: [
      'Domine o núcleo duro: Durkheim (fato social), Weber (ação social), Marx (trabalho/mais-valia) e contemporâneos (Foucault, Bauman, Bourdieu).',
      'Conecte conceitos clássicos a exemplos atuais (plataformização, indústria cultural, racismo estrutural).',
      'Revise os marcos de cidadania, democracia e movimentos sociais no Brasil.',
    ],
    whenInterpretacao: [
      'Procure o recorte exato do fenômeno: mundo do trabalho, desigualdade de gênero/raça, consumo ou mídia.',
      'Afaste alternativas que culpabilizam indivíduos ou tratam fatos sociais como "naturais".',
      'Relacione sempre o argumento à perspectiva crítica apresentada no texto-base.',
    ],
    whenDesatencao: [
      'Atenção para não confundir etnocentrismo com relativismo cultural ou integração com segregação.',
      'Releia se o enunciado aborda causa estrutural ou consequência social do processo descrito.',
      'Confira o autor e o ano na fonte do texto.',
    ],
    activeReviewIdeas: [
      'Criar um quadro "Conceito → Autor → Exemplo no Brasil atual".',
      'Flashcard com pares opostos (ex.: mais-valia absoluta × relativa; fordismo × toyotismo).',
      'Resolver 5 questões de Sociologia justificando por que os 4 distratores reduzem o fenômeno.',
    ],
  },
  linguagens: {
    family: 'linguagens',
    label: 'Linguagens e Português',
    howToCorrect:
      'Antes de marcar, aponte com o dedo a frase-prova no texto que sustenta a resposta certa. Quando errar interpretação ou gramática contextual, escreva em 1 linha por que a alternativa que você marcou parecia sedutora (extrapolação, redução parcial ou troca do sujeito da ação).',
    whenLacuna: [
      'Revise funções da linguagem (referencial, emotiva, conativa, fática, metalinguística, poética) e figuras principais.',
      'Em gramática aplicada, foque nos conectivos (valor semântico das conjunções) e referenciação pronominal.',
      'Estude variação linguística lembrando que toda variedade tem lógica social e adequação de registro.',
    ],
    whenInterpretacao: [
      'Identifique primeiro o gênero textual, o público-alvo e o objetivo comunicativo antes de avaliar as opções.',
      'Para cada alternativa candidata, pergunte: "isso está no texto ou eu inventei por fora?".',
      'Em campanhas e charges, cruze texto verbal e imagem não verbal juntos.',
    ],
    whenDesatencao: [
      'Releia o comando verificando se ele pede o efeito de sentido da palavra/recurso ou o tema geral do texto.',
      'Não marque uma alternativa só porque contém uma verdade bonita fora do recorte do texto.',
      'Confira o referente exato de pronomes ("esse", "cujo", "lhe", "onde").',
    ],
    activeReviewIdeas: [
      'Treinar 5 questões sublinhando a frase-prova antes de olhar as alternativas.',
      'Criar flashcard "Alternativa certa × Distrator clássico (extrapolação/redução)".',
      'Listar 6 conjunções que você costuma confundir com exemplos curtos.',
    ],
  },
  literatura: {
    family: 'literatura',
    label: 'Literatura',
    howToCorrect:
      'Em questões com trecho literário, observe voz do narrador/eu lírico, ironia, recursos expressivos e contexto histórico-estético. Para vestibulares com obras obrigatórias (FUVEST e UniRV), ligue o erro ao capítulo/núcleo de personagens da obra ou ao projeto estético do autor.',
    whenLacuna: [
      'Para obras obrigatórias, faça uma ficha de 1 página por livro: enredo, narrador, 4 personagens-chave, temas e contexto.',
      'Domine os traços essenciais de Realismo, Modernismo e Literatura Contemporânea antes de decorar listas de autores.',
      'Reconheça os principais recursos expressivos em poemas (metáfora, metonímia, ironia, antítese, aliteração).',
    ],
    whenInterpretacao: [
      'Nunca leia poema ao pé da letra: observe conotação, quebra de expectativa e postura do eu lírico.',
      'Em textos machadianos ou modernistas, busque marcas de ironia e crítica implícita ao comportamento social.',
      'Leia o título da obra e o ano na fonte para situar a escola literária antes de responder.',
    ],
    whenDesatencao: [
      'Cuidado para não atribuir ao autor a opinião preconceituosa ou irônica de um narrador-personagem.',
      'Confira se a questão pergunta sobre a forma do texto (versificação/foco narrativo) ou sobre o enredo.',
      'Nas obras obrigatórias, atenção à troca de nomes de personagens secundários.',
    ],
    activeReviewIdeas: [
      'Reconstruir em 5 tópicos o enredo e os conflitos de uma obra obrigatória.',
      'Analisar 1 poema curto identificando eu lírico, tema e 2 figuras de linguagem.',
      'Criar flashcards ligando obras/autores aos seus temas e estilos centrais.',
    ],
  },
  idiomas: {
    family: 'idiomas',
    label: 'Língua Estrangeira (Inglês / Espanhol)',
    howToCorrect:
      'Treine a leitura estratégica: leia primeiro o comando em português e passe os olhos pelas alternativas para saber o que procurar; depois localize no texto as palavras-chave e o parágrafo correspondente. Liste todos os vocábulos desconhecidos decisivos e falsos cognatos em um bloquinho de vocabulário.',
    whenLacuna: [
      'Crie flashcards com os falsos cognatos e conectivos que você errou (however, although, despite, sino, todavía, mientras).',
      'Leia 1 texto curto por dia da mesma fonte do vestibular, marcando verbos e conectores de contraste.',
      'Pratique inferir o significado de palavras novas pelo contexto da frase antes de usar dicionário.',
    ],
    whenInterpretacao: [
      'Não traduza palavra por palavra: capture a ideia central de cada parágrafo.',
      'Atenção a mudanças de direção no argumento introduzidas por "but", "however", "yet", "sin embargo".',
      'Em charges e tiras estrangeiras, o humor quase sempre está na última fala e em duplo sentido.',
    ],
    whenDesatencao: [
      'Confira prefixos de negação (un-, in-, dis-, -less) que invertem completamente o sentido da frase.',
      'Atenção aos tempos verbais (passado vs. futuro/hipótese) e referências de pronomes.',
      'Em V/F (UniRV), confirme cada dado numérico ou cronológico diretamente na linha do texto.',
    ],
    activeReviewIdeas: [
      '5 flashcards novos de vocabulário/conectivos tirados exclusivamente das questões que errou.',
      'Resumir um artigo curto em inglês/espanhol em 2 frases em português.',
      'Fazer uma bateria cronometrada de 5 questões aplicando leitura orientada pelo comando.',
    ],
  },
  artes: {
    family: 'artes',
    label: 'Artes',
    howToCorrect:
      'Observe técnica, linguagem artística (visual, cênica, musical, audiovisual), relação entre forma e contexto histórico e diálogo com patrimônio/curadoria. Compare sempre o texto de apoio com a imagem ou obra descrita.',
    whenLacuna: [
      'Revise os grandes movimentos (Vanguardas, Modernismo brasileiro, Arte Contemporânea e culturas afro-indígenas).',
      'Diferencie elementos formais básicos: composição, suporte, performance, instalação, fotografia e música.',
      'Relacione manifestações culturais populares e eruditas sem hierarquia.',
    ],
    whenInterpretacao: [
      'Observe legenda (título, ano, técnica, artista) antes de interpretar a obra.',
      'Pergunte qual ruptura ou intenção estética a obra propõe frente ao padrão da sua época.',
      'Em questões sobre patrimônio e museus, priorize democratização, memória e diversidade cultural.',
    ],
    whenDesatencao: [
      'Verifique se a questão trata do aspecto técnico/formal ou da crítica social da obra.',
      'Não misture movimentos próximos (ex.: Cubismo × Surrealismo, Tropicália × Concretismo).',
      'Confira datas e contextos geográficos na legenda.',
    ],
    activeReviewIdeas: [
      'Descrever 1 obra famosa ligando movimento, técnica e intenção estética.',
      'Criar flashcards com pares de movimentos artísticos e suas marcas principais.',
      'Resolver 5 questões integradas de Linguagens/Artes destacando a relação forma-sentido.',
    ],
  },
  ed_fisica: {
    family: 'ed_fisica',
    label: 'Educação Física e Práticas Corporais',
    howToCorrect:
      'Conecte a prática corporal descrita (esporte, dança, luta, ginástica, jogo) às dimensões fisiológica, sociocultural e midiática. Nos vestibulares, a disciplina cobra crítica ao padrão corporal, acesso democrático e diferenças entre esporte de rendimento e saúde.',
    whenLacuna: [
      'Diferencie metabolismo aeróbico × anaeróbico, sedentarismo, ergonomia e saúde coletiva.',
      'Revise os eixos culturais das práticas corporais (lazer, inclusão, identidade e espetacularização na mídia).',
      'Estude a diferença entre jogo popular/brincadeira e esporte institucionalizado.',
    ],
    whenInterpretacao: [
      'Avalie qual dimensão o texto enfatiza: biológica (fisiologia/lesões) ou social (inclusão, gênero, consumo).',
      'Rejeite alternativas que reduzam prática corporal apenas à estética ou alto rendimento.',
      'Use as palavras do texto-base para diferenciar lazer comunitário de indústria fitness.',
    ],
    whenDesatencao: [
      'Releia o comando para checar se pergunta sobre benefício fisiológico ou crítica sociocultural.',
      'Atenção a termos absolutos em questões de saúde e nutrição esportiva.',
      'Verifique dados gráficos sobre atividade física por faixa etária.',
    ],
    activeReviewIdeas: [
      'Resumir em 3 linhas a diferença entre prática corporal para saúde, lazer e alto rendimento.',
      'Resolver 5 questões de Linguagens ligadas a corpo, mídia e esporte.',
      'Criar 2 flashcards com conceitos confundíveis de fisiologia do exercício ou cultura corporal.',
    ],
  },
  redacao: {
    family: 'redacao',
    label: 'Redação e Proposta Textual',
    howToCorrect:
      'Compare a sua produção com a grade oficial da banca (ENEM C1–C5, UniRV Anexo III, UFG ou critérios Q1–Q4 da FUVEST). Identifique exatamente qual critério tirou pontos (fuga parcial de recorte temático, falta de progressão argumentativa, repertório solto ou falha de norma-padrão) e reescreva apenas aquele parágrafo.',
    whenLacuna: [
      'Reescreva o parágrafo mais fraco aplicando a estrutura: tópico frasal → repertório conectado → análise crítica.',
      'Revise os critérios eliminatórios da banca (título na UniRV, proposta marcada na FUVEST, direitos humanos no ENEM).',
      'Amplie seu repertório ativo no módulo Repertórios ligado a pelo menos 3 eixos temáticos.',
    ],
    whenInterpretacao: [
      'Desmembre a frase-tema em palavras-chave obrigatórias antes de começar o rascunho.',
      'Verifique se sua tese responde a TODO o recorte temático, não só ao assunto amplo.',
      'Na FUVEST, avalie qual das 2 propostas e qual gênero você domina melhor antes de escolher.',
    ],
    whenDesatencao: [
      'Faça revisão final exclusiva de crase, vírgula, concordância e repetição lexical antes de passar a limpo.',
      'Confira o número mínimo e máximo de linhas (ex.: UniRV exige 20–25 linhas!).',
      'Verifique se preencheu marcação de proposta/alternativa no cabeçalho.',
    ],
    activeReviewIdeas: [
      'Reescrever uma introdução e uma conclusão de redação antiga em 15 minutos.',
      'Treinar 3 projetos de texto (apenas tese + D1 + D2 + intervenção) para temas diferentes.',
      'Revisar seu caderno pessoal com os 5 erros gramaticais que mais se repetem nos seus textos.',
    ],
  },
  geral: {
    family: 'geral',
    label: 'Prova Geral / Multidisciplinar',
    howToCorrect:
      'Identifique primeiro a disciplina específica desta questão no autocomplete do edital para destravar a estratégia da matéria. Refaça em folha em branco sem olhar o gabarito comentado e registre em uma frase o que você precisava ter percebido.',
    whenLacuna: [
      'Selecione o tópico exato no edital para receber pré-requisitos e bateria dirigida.',
      'Estude um bloco focado de 25–30 min apenas do subtema errado.',
      'Agende revisão espaçada e reteste em D+3.',
    ],
    whenInterpretacao: [
      'Sublinhe a pergunta final do comando antes de olhar o texto ou as alternativas.',
      'Aponte no enunciado as palavras-chave que sustentam o gabarito.',
      'Justifique em 1 linha por que o distrator que você marcou está errado.',
    ],
    whenDesatencao: [
      'Crie uma regra anti-erro curta para reler antes do próximo simulado.',
      'Confira comando negativo, unidade e marcação de gabarito em blocos de 5 questões.',
      'Sinalize como "erro de questão fácil" se você já sabia resolver sem esforço.',
    ],
    activeReviewIdeas: [
      'Refazer a questão do zero em D+3 sem olhar o caderno.',
      'Criar um flashcard com o gatilho do enunciado na frente e a sacada no verso.',
      'Resolver 5 questões do mesmo assunto cronometradas.',
    ],
  },
};

export function getDisciplinePlaybook(disciplineIdOrArea?: string | null): MentorDisciplinePlaybook {
  const raw = String(disciplineIdOrArea || '').trim();
  if (raw && raw in DISCIPLINE_ID_TO_FAMILY) {
    return MENTOR_DISCIPLINE_PLAYBOOKS[DISCIPLINE_ID_TO_FAMILY[raw]];
  }
  if (raw && raw in EXAM_AREA_TO_FAMILY) {
    return MENTOR_DISCIPLINE_PLAYBOOKS[EXAM_AREA_TO_FAMILY[raw]];
  }
  const lower = raw.toLowerCase();
  if (lower.includes('mat')) return MENTOR_DISCIPLINE_PLAYBOOKS.matematica;
  if (lower.includes('fis') || lower.includes('fís')) return MENTOR_DISCIPLINE_PLAYBOOKS.fisica;
  if (lower.includes('qui') || lower.includes('quí')) return MENTOR_DISCIPLINE_PLAYBOOKS.quimica;
  if (lower.includes('bio')) return MENTOR_DISCIPLINE_PLAYBOOKS.biologia;
  if (lower.includes('his') || lower.includes('hist')) return MENTOR_DISCIPLINE_PLAYBOOKS.historia;
  if (lower.includes('geo')) return MENTOR_DISCIPLINE_PLAYBOOKS.geografia;
  if (lower.includes('fil')) return MENTOR_DISCIPLINE_PLAYBOOKS.filosofia;
  if (lower.includes('soc')) return MENTOR_DISCIPLINE_PLAYBOOKS.sociologia;
  if (lower.includes('lit')) return MENTOR_DISCIPLINE_PLAYBOOKS.literatura;
  if (lower.includes('ing') || lower.includes('esp') || lower.includes('idiom')) return MENTOR_DISCIPLINE_PLAYBOOKS.idiomas;
  if (lower.includes('art')) return MENTOR_DISCIPLINE_PLAYBOOKS.artes;
  if (lower.includes('educa') || lower.includes('ed.')) return MENTOR_DISCIPLINE_PLAYBOOKS.ed_fisica;
  if (lower.includes('red')) return MENTOR_DISCIPLINE_PLAYBOOKS.redacao;
  if (lower.includes('port') || lower.includes('ling')) return MENTOR_DISCIPLINE_PLAYBOOKS.linguagens;
  return MENTOR_DISCIPLINE_PLAYBOOKS.geral;
}

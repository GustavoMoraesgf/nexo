import { ALL_SYLLABUS_TOPICS, deriveBoardFromError } from './syllabusData.ts';
import type { SyllabusTopicItem } from './syllabusData.ts';
import { addDaysISO, computeStudyDay } from './rules.ts';
import { getDisciplinePlaybook } from './mentorPlaybooks.ts';
import type {
  ErrorNote,
  Exam,
  ExamArea,
  ExamBoard,
  MentorAction,
  MentorCorrectionSummary,
  MentorFragileHit,
  MentorPriorityItem,
  MentorProtocol,
  MentorReason,
  MentorRedoResult,
  MentorRetest,
  MentorSubReasonItem,
} from './types.ts';

export const MENTOR_SUB_REASONS: Record<MentorReason, readonly MentorSubReasonItem[]> = {
  lacuna: [
    { id: 'nao_estudado', label: 'Nunca estudei esse conteúdo' },
    { id: 'esqueci', label: 'Já estudei, mas esqueci (fórmula, conceito, data)' },
    { id: 'nao_apliquei', label: 'Sabia a teoria, mas não soube aplicar' },
    { id: 'base_fraca', label: 'Travei num pré-requisito (ex.: conta, vocabulário base)' },
  ],
  desatencao: [
    { id: 'comando', label: 'Li errado o comando (pedia INCORRETA, EXCETO, a mais adequada…)' },
    { id: 'conta', label: 'Erro de conta / sinal / arredondamento' },
    { id: 'unidade', label: 'Unidade ou escala errada' },
    { id: 'marcacao', label: 'Marquei a letra errada no gabarito' },
    { id: 'pressa', label: 'Respondi rápido demais, sem conferir' },
  ],
  interpretacao: [
    { id: 'texto_base', label: 'Não entendi o texto-base' },
    { id: 'grafico_tabela', label: 'Li errado gráfico, tabela ou imagem' },
    { id: 'distrator', label: 'Caí numa alternativa "quase certa" (distrator)' },
    { id: 'extrapolei', label: 'Extrapolei: usei informação que o texto não dava' },
  ],
  tempo: [
    { id: 'chute_tempo', label: 'Chutei porque o tempo acabou' },
    { id: 'preso', label: 'Fiquei preso tempo demais nessa questão' },
    { id: 'ordem', label: 'Má ordem de resolução da prova' },
    { id: 'cansaco', label: 'Cansaço no fim da prova' },
  ],
} as const;

export const MENTOR_REASON_META: Record<MentorReason, { label: string; short: string; color: string }> = {
  desatencao: { label: 'Falta de atenção / leitura', short: 'Atenção', color: '#F59E0B' },
  lacuna: { label: 'Lacuna teórica (conteúdo)', short: 'Teoria', color: '#DC2626' },
  interpretacao: { label: 'Interpretação do enunciado', short: 'Interpretação', color: '#0284C7' },
  tempo: { label: 'Falta de tempo / ritmo', short: 'Tempo', color: '#8B5CF6' },
};

export function getSubReasonLabel(reason: MentorReason | string | null | undefined, subReason: string | null | undefined): string | null {
  if (!reason || !subReason) return null;
  const list = MENTOR_SUB_REASONS[reason as MentorReason];
  if (!list) return null;
  return list.find((item) => item.id === subReason)?.label ?? null;
}

export interface DiagnoseAnswersInput {
  redoResult: MentorRedoResult;
  /** Quando acertou sozinho (Etapa 2 da árvore) */
  whatHappenedInExam?:
    | 'comando'
    | 'conta'
    | 'unidade'
    | 'marcacao'
    | 'pressa'
    | 'chute_tempo'
    | 'preso'
    | 'ordem'
    | 'cansaco'
    | 'texto_base'
    | 'grafico_tabela'
    | 'distrator'
    | 'extrapolei';
  /** Quando não conseguiu refazer e leu a resolução (Etapa 3 da árvore) */
  afterReadingSolution?:
    | 'nao_estudado'
    | 'esqueci'
    | 'nao_apliquei'
    | 'base_fraca'
    | 'texto_base'
    | 'grafico_tabela'
    | 'distrator'
    | 'extrapolei';
}

export interface DiagnoseResult {
  reason: MentorReason;
  sub_reason: string;
  confidence: 'alta' | 'media';
  explanation: string;
}

export function diagnoseFromAnswers(answers: DiagnoseAnswersInput): DiagnoseResult {
  if (answers.redoResult === 'acertei_com_dica') {
    return {
      reason: 'lacuna',
      sub_reason: 'esqueci',
      confidence: 'alta',
      explanation: 'Você já tem a lógica da questão, mas precisou de um empurrão na fórmula ou no conceito.',
    };
  }

  if (answers.redoResult === 'acertei_sozinho') {
    const hap = answers.whatHappenedInExam ?? 'pressa';
    switch (hap) {
      case 'comando':
        return {
          reason: 'desatencao',
          sub_reason: 'comando',
          confidence: 'alta',
          explanation: 'O conteúdo já é seu: o ponto escapou na leitura do que o comando realmente pedia.',
        };
      case 'conta':
        return {
          reason: 'desatencao',
          sub_reason: 'conta',
          confidence: 'alta',
          explanation: 'Você domina a ideia da questão, mas houve tropeço operacional na conta ou no sinal.',
        };
      case 'unidade':
        return {
          reason: 'desatencao',
          sub_reason: 'unidade',
          confidence: 'alta',
          explanation: 'O raciocínio estava certo, mas a escala ou unidade de medida derrubou a resposta final.',
        };
      case 'marcacao':
        return {
          reason: 'desatencao',
          sub_reason: 'marcacao',
          confidence: 'alta',
          explanation: 'Você resolveu corretamente e perdeu ponto apenas na hora de passar para o cartão-resposta.',
        };
      case 'pressa':
        return {
          reason: 'desatencao',
          sub_reason: 'pressa',
          confidence: 'alta',
          explanation: 'Questão acessível resolvida rápido demais sem checagem final.',
        };
      case 'chute_tempo':
        return {
          reason: 'tempo',
          sub_reason: 'chute_tempo',
          confidence: 'alta',
          explanation: 'Não faltou conhecimento — faltou tempo restante no relógio para resolver com calma.',
        };
      case 'preso':
        return {
          reason: 'tempo',
          sub_reason: 'preso',
          confidence: 'alta',
          explanation: 'Você gastou minutos demais travado nesta questão e prejudicou a tomada de decisão.',
        };
      case 'ordem':
        return {
          reason: 'tempo',
          sub_reason: 'ordem',
          confidence: 'alta',
          explanation: 'A ordem escolhida para atacar a prova deixou esta questão no pior momento do seu ritmo.',
        };
      case 'cansaco':
        return {
          reason: 'tempo',
          sub_reason: 'cansaco',
          confidence: 'alta',
          explanation: 'A queda de energia no final da prova tirou clareza de uma questão que você sabe fazer.',
        };
      case 'grafico_tabela':
        return {
          reason: 'interpretacao',
          sub_reason: 'grafico_tabela',
          confidence: 'alta',
          explanation: 'A leitura visual de eixos, legenda ou tabela desviou seu caminho na hora da prova.',
        };
      case 'distrator':
        return {
          reason: 'interpretacao',
          sub_reason: 'distrator',
          confidence: 'alta',
          explanation: 'Você chegou perto da resposta, mas caiu na armadilha da alternativa "quase certa".',
        };
      case 'extrapolei':
        return {
          reason: 'interpretacao',
          sub_reason: 'extrapolei',
          confidence: 'alta',
          explanation: 'Você trouxe informação externa que não estava sustentada pelo enunciado.',
        };
      case 'texto_base':
      default:
        return {
          reason: 'interpretacao',
          sub_reason: 'texto_base',
          confidence: 'alta',
          explanation: 'Sem pressão de relógio você entendeu a questão — o ruído foi interpretar o texto na prova.',
        };
    }
  }

  // answers.redoResult === 'nao_consegui'
  const sol = answers.afterReadingSolution ?? 'nao_apliquei';
  switch (sol) {
    case 'nao_estudado':
      return {
        reason: 'lacuna',
        sub_reason: 'nao_estudado',
        confidence: 'alta',
        explanation: 'Este assunto ainda não entrou no seu repertório ativo e pede estudo enxuto e focado.',
      };
    case 'esqueci':
      return {
        reason: 'lacuna',
        sub_reason: 'esqueci',
        confidence: 'alta',
        explanation: 'Você já viu o tema antes, mas faltou retenção da fórmula ou conceito-chave na hora H.',
      };
    case 'base_fraca':
      return {
        reason: 'lacuna',
        sub_reason: 'base_fraca',
        confidence: 'alta',
        explanation: 'O bloqueio não está no tema avançado, e sim em um degrau anterior que precisa ser destravado.',
      };
    case 'texto_base':
      return {
        reason: 'interpretacao',
        sub_reason: 'texto_base',
        confidence: 'alta',
        explanation: 'Você conhecia a matéria, mas a barreira estava em decodificar o texto-base.',
      };
    case 'grafico_tabela':
      return {
        reason: 'interpretacao',
        sub_reason: 'grafico_tabela',
        confidence: 'alta',
        explanation: 'Você sabia o conteúdo, mas faltou traduzir corretamente os dados do gráfico, tabela ou imagem.',
      };
    case 'distrator':
      return {
        reason: 'interpretacao',
        sub_reason: 'distrator',
        confidence: 'media',
        explanation: 'A dúvida ficou entre alternativas muito parecidas por detalhe de interpretação.',
      };
    case 'extrapolei':
      return {
        reason: 'interpretacao',
        sub_reason: 'extrapolei',
        confidence: 'media',
        explanation: 'A resolução mostrou que era preciso se ater estritamente ao que o texto afirmava.',
      };
    case 'nao_apliquei':
    default:
      return {
        reason: 'lacuna',
        sub_reason: 'nao_apliquei',
        confidence: 'alta',
        explanation: 'Você conhece a teoria no papel, mas precisa treinar o reconhecimento de como ela aparece na prova.',
      };
  }
}

/**
 * Pré-requisitos reais validados contra ALL_SYLLABUS_TOPICS.
 * Cobertura completa de Matemática, Física e Química do ENEM + fallback automático por macroTopic.
 */
export const MENTOR_PREREQUISITES: Record<string, string[]> = {
  // Matemática ENEM
  'enem:mt:basica:porcentagem': ['enem:mt:basica:razao_proporcao'],
  'enem:mt:geom:plana': ['enem:mt:basica:razao_proporcao'],
  'enem:mt:geom:espacial': ['enem:mt:geom:plana', 'enem:mt:basica:razao_proporcao'],
  'enem:mt:geom:analitica': ['enem:mt:func:afim', 'enem:mt:geom:plana'],
  'enem:mt:func:grafico': ['enem:mt:basica:outros'],
  'enem:mt:func:afim': ['enem:mt:func:grafico', 'enem:mt:basica:razao_proporcao'],
  'enem:mt:func:exponencial_log': ['enem:mt:func:grafico', 'enem:mt:func:afim'],
  'enem:mt:func:quadratica': ['enem:mt:func:grafico', 'enem:mt:func:afim'],
  'enem:mt:func:trigonometricas': ['enem:mt:out:trigonometria', 'enem:mt:func:grafico'],
  'enem:mt:func:outras': ['enem:mt:func:afim', 'enem:mt:func:grafico'],
  'enem:mt:est:graficos': ['enem:mt:basica:porcentagem'],
  'enem:mt:est:tendencia_central': ['enem:mt:est:media_aritmetica'],
  'enem:mt:est:media_aritmetica': ['enem:mt:basica:outros'],
  'enem:mt:est:media_ponderada': ['enem:mt:est:media_aritmetica', 'enem:mt:basica:razao_proporcao'],
  'enem:mt:comb:probabilidade': ['enem:mt:comb:pfc', 'enem:mt:basica:razao_proporcao'],
  'enem:mt:comb:combinacao': ['enem:mt:comb:pfc'],
  'enem:mt:comb:permutacao': ['enem:mt:comb:pfc'],
  'enem:mt:out:pa_pg': ['enem:mt:basica:porcentagem'],
  'enem:mt:out:trigonometria': ['enem:mt:geom:plana', 'enem:mt:basica:razao_proporcao'],

  // Física ENEM
  'enem:fis:eletro:ohm': ['enem:mt:basica:razao_proporcao'],
  'enem:fis:eletro:circuitos': ['enem:fis:eletro:ohm'],
  'enem:fis:eletro:potencia': ['enem:fis:eletro:ohm', 'enem:mt:basica:razao_proporcao'],
  'enem:fis:din:leis_newton': ['enem:fis:cin:mu_muv'],
  'enem:fis:din:trabalho_energia': ['enem:fis:din:leis_newton', 'enem:fis:cin:mu_muv'],
  'enem:fis:din:impulso': ['enem:fis:din:leis_newton', 'enem:fis:cin:mu_muv'],
  'enem:fis:termo:calorimetria': ['enem:mt:basica:razao_proporcao'],
  'enem:fis:termo:transmissao': ['enem:fis:termo:calorimetria'],
  'enem:fis:termo:gases_termodinamica': ['enem:fis:termo:calorimetria', 'enem:fis:din:trabalho_energia'],
  'enem:fis:ond:fenomenos': ['enem:fis:ond:fundamentos'],
  'enem:fis:ond:matematica': ['enem:fis:ond:fundamentos', 'enem:mt:basica:sistemas_numeracao'],
  'enem:fis:cin:lancamentos': ['enem:fis:cin:mu_muv'],
  'enem:fis:opt:fundamentos_refracao': ['enem:fis:ond:fenomenos', 'enem:mt:out:trigonometria'],
  'enem:fis:out:hidro_eletromag': ['enem:fis:din:leis_newton', 'enem:fis:eletro:circuitos'],

  // Química ENEM
  'enem:qui:geral:estequiometria': ['enem:qui:geral:basica', 'enem:mt:basica:razao_proporcao'],
  'enem:qui:geral:inorganica': ['enem:qui:geral:basica', 'enem:qui:atom:ligacoes_modelos_tabela'],
  'enem:qui:fisico:solucoes': ['enem:qui:geral:basica', 'enem:qui:geral:estequiometria', 'enem:mt:basica:razao_proporcao'],
  'enem:qui:fisico:equilibrio': ['enem:qui:fisico:solucoes', 'enem:qui:geral:inorganica'],
  'enem:qui:fisico:termoquimica': ['enem:qui:geral:estequiometria', 'enem:qui:atom:ligacoes_modelos_tabela'],
  'enem:qui:fisico:eletroquimica': ['enem:qui:geral:inorganica', 'enem:qui:geral:estequiometria'],
  'enem:qui:org:isomeria_cadeias_funcoes': ['enem:qui:atom:ligacoes_modelos_tabela'],
  'enem:qui:org:reacoes': ['enem:qui:org:isomeria_cadeias_funcoes', 'enem:qui:atom:intermoleculares'],
  'enem:qui:atom:intermoleculares': ['enem:qui:atom:ligacoes_modelos_tabela'],
};

/**
 * Armadilhas clássicas nos tópicos ENEM essenciais (1–2 frases diretas).
 */
export const MENTOR_TOPIC_TRAPS: Record<string, string> = {
  'enem:mt:basica:razao_proporcao':
    'Inverter grandezas inversamente proporcionais (ex.: mais torneiras = menos tempo) ou esquecer de elevar a escala linear ao quadrado para áreas e ao cubo para volumes.',
  'enem:mt:basica:porcentagem':
    'Somar ou subtrair descontos/aumentos sucessivos diretamente (dois descontos de 20% dão 36%, não 40%) ou calcular sobre a base errada.',
  'enem:mt:geom:espacial':
    'Esquecer de converter unidades (1 L = 1 dm³ = 1.000 cm³, 1 m³ = 1.000 L) ou dividir por 3 o volume do prisma em vez do volume de pirâmides e cones.',
  'enem:mt:geom:plana':
    'Usar raio quando a figura informa diâmetro ou aplicar semelhança linear achando que a razão das áreas é k em vez de k².',
  'enem:mt:func:grafico':
    'Confundir leitura pontual (valor de f(x)) com taxa de variação (inclinação da reta) ou ignorar a escala inicial diferente de zero no eixo Y.',
  'enem:mt:func:afim':
    'Trocar o coeficiente angular (variação por unidade) pelo valor fixo inicial ou errar o sinal em retas decrescentes.',
  'enem:mt:est:graficos':
    'Comparar barras pela altura visual sem olhar se o eixo vertical está truncado ou se o gráfico mostra valores absolutos em vez de percentuais.',
  'enem:mt:est:tendencia_central':
    'Esquecer de ordenar os dados em rol crescente antes de procurar a mediana — ou tirar média simples quando o grupo tem pesos diferentes.',
  'enem:mt:comb:probabilidade':
    'Não restringir o espaço amostral na probabilidade condicional ("dado que…") ou confundir eventos independentes ("e") com mutuamente exclusivos ("ou").',
  'enem:bio:ecologia:geral':
    'Confundir cadeia com teia alimentar ou achar que a energia se recicla como a matéria — nos ecossistemas, apenas a matéria cicla; a energia flui e se dissipa.',
  'enem:bio:ecologia:poluicao':
    'Trocar eutrofização (excesso de nutrientes → algas → bactérias aeróbicas consomem O₂) por magnificação trófica (acúmulo crescente de metais/pesticidas nos níveis superiores).',
  'enem:bio:fisiologia':
    'Inverter a ação de hormônios antagônicos (insulina baixa a glicemia; glucagon aumenta) ou esquecer que sangue venoso e arterial não significam veia vs. artéria na circulação pulmonar.',
  'enem:bio:bioenergetica':
    'Achar que plantas não fazem respiração celular de dia ou confundir fermentação lática (músculo/iogurte, sem CO₂) com alcoólica (leveduras, libera CO₂).',
  'enem:bio:molecular':
    'Trocar transcrição (DNA → RNA) por tradução (RNAm → proteína) ou confundir terapia gênica / transgênico com clonagem reprodutiva.',
  'enem:fis:eletro:circuitos':
    'Somar resistores em paralelo como se estivessem em série ou esquecer que voltímetro ideal vai em paralelo e amperímetro ideal vai em série.',
  'enem:fis:eletro:potencia':
    'Calcular energia em kWh usando potência em Watts e tempo em minutos sem converter para kW e horas.',
  'enem:fis:din:trabalho_energia':
    'Aplicar conservação de energia mecânica quando há atrito dissipando calor sem descontar o trabalho da força não conservativa.',
  'enem:fis:din:leis_newton':
    'Achar que ação e reação se anulam (elas atuam em corpos diferentes!) ou esquecer que velocidade constante significa força resultante nula.',
  'enem:fis:termo:calorimetria':
    'Misturar calor sensível (mcΔT, varia temperatura) com calor latente (mL, muda estado físico a temperatura constante) na mesma etapa.',
  'enem:fis:termo:transmissao':
    'Confundir convecção (movimento de fluidos por diferença de densidade) com irradiação (ondas eletromagnéticas, única que ocorre no vácuo).',
  'enem:fis:ond:fenomenos':
    'Na passagem de onda entre meios diferentes, achar que a frequência muda: a frequência depende só da fonte; mudam velocidade e comprimento de onda.',
  'enem:qui:geral:basica':
    'Confundir sistema homogêneo/heterogêneo com substância pura/mistura ou errar na escolha do método de separação entre líquidos imiscíveis (decantação) e miscíveis (destilação).',
  'enem:qui:geral:estequiometria':
    'Fazer a regra de três antes de balancear a equação química ou aplicar o rendimento/pureza no sentido invertido (multiplicar quando deveria dividir).',
  'enem:qui:fisico:solucoes':
    'Na diluição (C₁V₁ = C₂V₂), usar como V₂ apenas o volume de água adicionado em vez do volume total final da solução.',
  'enem:qui:fisico:equilibrio':
    'Achar que catalisador desloca o equilíbrio ou altera o rendimento — ele só reduz a energia de ativação e acelera a chegada ao equilíbrio.',
  'enem:qui:org:reacoes':
    'Confundir esterificação (ácido + álcool → éster + água) com saponificação (hidrólise alcalina de triglicerídeo) ou errar na oxidação de álcoois primários/secundários.',
  'enem:qui:atom:intermoleculares':
    'Esquecer que ligações de hidrogênio exigem H ligado diretamente a F, O ou N — ter apenas oxigênio na molécula não garante ponte de hidrogênio entre suas próprias moléculas.',
  'enem:his:br:republica':
    'Confundir a política café-com-leite da 1ª República com o populismo trabalhista da Era Vargas ou atribuir direitos da CLT a governos militares.',
  'enem:his:br:colonia':
    'Reduzir a economia colonial apenas ao açúcar/ouro e ignorar o papel da escravidão urbana, da pecuária e da resistência quilombola e indígena.',
  'enem:his:ger:contemporanea':
    'Tratar regimes totalitários europeus, Guerra Fria e ditaduras latino-americanas como fenômenos idênticos sem respeitar o alinhamento geopolítico específico.',
  'enem:geo:geral:fisica':
    'Ler o gráfico do climograma invertido: barras são sempre pluviosidade (mm) e a linha é temperatura (°C); meses quentes no meio do ano indicam Hemisfério Norte.',
  'enem:geo:geral:economica':
    'Achar que a globalização homogeneizou a economia igualmente — o padrão é a fragmentação produtiva (DIT) com concentração tecnológica nos países centrais.',
  'enem:geo:br:economica':
    'Opor agronegócio exportador a agricultura familiar sem perceber que a maior parte dos alimentos da mesa interna vem da pequena propriedade.',
  'enem:geo:br:humana':
    'Confundir redução na taxa de fecundidade com queda imediata da população total (a pirâmide ainda envelhece por inércia demográfica).',
  'enem:fil:contemp:etica_frankfurt':
    'Confundir crítica à Indústria Cultural (padronização para lucro e passividade) com rejeição à tecnologia ou defesa de elitismo artístico.',
  'enem:fil:moderna:descartes_kant_contrat':
    'Trocar os contratualistas: em Hobbes a natureza é guerra de todos contra todos; em Locke o Estado protege a propriedade; em Rousseau a sociedade corrompe e vale a vontade geral.',
  'enem:fil:antiga:socrates_aristoteles':
    'Atribuir o mundo das ideias perfeitas a Aristóteles (é de Platão!) — Aristóteles parte da observação do mundo sensível e da ética da justa medida.',
  'enem:soc:diversidade':
    'Tratar desigualdades raciais ou de gênero como desvios individuais em vez de fenômenos estruturais e institucionais.',
  'enem:soc:tematica':
    'Confundir trabalho como valor social/cultural com emprego formal assalariado ou ignorar a crítica ao preconceito cultural (etnocentrismo).',
  'enem:lin:interp:jornal_prosa_verso':
    'Marcar alternativa verdadeira na vida real, mas que extrapola ou muda a tese defendida no texto-base.',
  'enem:lin:interp:imagens_publicitarios':
    'Ignorar a interação entre imagem e texto verbal em campanhas, onde a ironia ou apelo visual inverte a leitura literal da frase.',
  'enem:lin:comunicacao':
    'Confundir função apelativa/conativa (foco no leitor, verbos no imperativo) com função referencial (foco na informação objetiva).',
  'enem:lin:variacoes':
    'Escolher alternativa prescritiva que trata gíria ou variedade regional como "erro de português" em vez de adequação situacional.',
  'enem:lit:intro':
    'Ler texto literário como texto puramente informativo e ignorar conotação, ambiguidade estética ou foco narrativo.',
  'enem:lit:realismo':
    'Levar ao pé da letra a fala cínica do narrador machadiano sem perceber a ironia crítica contra a elite da época.',
};

export function getTopicByKey(
  topicKey: string | null | undefined,
  syllabus: SyllabusTopicItem[] = ALL_SYLLABUS_TOPICS
): SyllabusTopicItem | null {
  if (!topicKey) return null;
  return syllabus.find((t) => t.key === topicKey) ?? null;
}

export function getPrerequisitesForTopic(
  topicKey: string | null | undefined,
  syllabus: SyllabusTopicItem[] = ALL_SYLLABUS_TOPICS
): Array<{ key: string; title: string; discipline: string }> {
  if (!topicKey) return [];
  const topicMap = new Map(syllabus.map((t) => [t.key, t]));
  const explicitKeys = MENTOR_PREREQUISITES[topicKey];
  if (explicitKeys && explicitKeys.length > 0) {
    return explicitKeys
      .map((k) => topicMap.get(k))
      .filter((t): t is SyllabusTopicItem => Boolean(t))
      .map((t) => ({ key: t.key, title: t.title, discipline: t.discipline }));
  }

  const current = topicMap.get(topicKey);
  if (!current) return [];
  // Fallback: tópico de menor recommendedOrder do mesmo macroTopic (diferente do atual)
  const candidates = syllabus
    .filter((t) => t.key !== current.key && t.disciplineId === current.disciplineId && t.macroTopic === current.macroTopic)
    .sort((a, b) => a.recommendedOrder - b.recommendedOrder);
  if (candidates.length > 0 && candidates[0].recommendedOrder < current.recommendedOrder) {
    return [{ key: candidates[0].key, title: candidates[0].title, discipline: candidates[0].discipline }];
  }
  return [];
}

function normalizeTextForMatch(raw: string | null | undefined): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function isErrorWithinDays(err: Pick<ErrorNote, 'error_date' | 'created_at'>, cutoffDayIso: string): boolean {
  const errDay =
    err.error_date && /^\d{4}-\d{2}-\d{2}$/.test(err.error_date)
      ? err.error_date
      : computeStudyDay(Number(err.created_at || Date.now()));
  return errDay >= cutoffDayIso;
}

export interface MentorLevelResult {
  level: 1 | 2 | 3;
  levelLabel: string;
  recentErrorsCount: number;
  failedRetestsCount: number;
  repeatedSubReasonCount: number;
}

export function computeMentorLevel(
  topicKeyOrTopic: string | null | undefined,
  allErrors: ErrorNote[],
  retests: MentorRetest[] = [],
  reason?: MentorReason | null,
  subReason?: string | null,
  nowMs: number = Date.now()
): MentorLevelResult {
  const todayIso = computeStudyDay(nowMs);
  const cutoffIso = addDaysISO(todayIso, -60);
  const activeErrors = allErrors.filter((e) => !e.deleted_at);
  const recentErrors = activeErrors.filter((e) => isErrorWithinDays(e, cutoffIso));

  const failedByErrorId = new Map<number, number>();
  for (const rt of retests) {
    if (rt.result === 'errei') {
      failedByErrorId.set(rt.error_id, (failedByErrorId.get(rt.error_id) ?? 0) + 1);
    }
  }

  // Regra especial para desatenção: escalonamento por subcausa (não por tópico)
  if (reason === 'desatencao') {
    const matchingSub = subReason
      ? recentErrors.filter((e) => e.reason === 'desatencao' && e.sub_reason === subReason)
      : recentErrors.filter((e) => e.reason === 'desatencao');
    const subCount = matchingSub.length;
    const failedRetestsCount = matchingSub.reduce((acc, e) => acc + (failedByErrorId.get(e.id) ?? 0), 0);

    if (subCount >= 3 || failedRetestsCount >= 2) {
      return {
        level: 3,
        levelLabel: 'Nível 3 – Voltar à base',
        recentErrorsCount: subCount,
        failedRetestsCount,
        repeatedSubReasonCount: subCount,
      };
    }
    if (subCount >= 2 || failedRetestsCount >= 1) {
      return {
        level: 2,
        levelLabel: 'Nível 2 – Reforço',
        recentErrorsCount: subCount,
        failedRetestsCount,
        repeatedSubReasonCount: subCount,
      };
    }
    return {
      level: 1,
      levelLabel: 'Nível 1 – Ajuste pontual',
      recentErrorsCount: Math.max(subCount, 0),
      failedRetestsCount,
      repeatedSubReasonCount: subCount,
    };
  }

  // Escalonamento por tópico (syllabus_key prioritário, ou título normalizado)
  const rawKey = String(topicKeyOrTopic || '').trim();
  const isLikelySyllabusKey = rawKey.includes(':');
  const normTopic = normalizeTextForMatch(rawKey);

  const matchingRecent = recentErrors.filter((e) => {
    if (isLikelySyllabusKey && e.syllabus_key) {
      return e.syllabus_key === rawKey;
    }
    if (!normTopic) return false;
    if (e.syllabus_key === rawKey) return true;
    return normalizeTextForMatch(e.topic) === normTopic;
  });

  const matchingAllTime = activeErrors.filter((e) => {
    if (isLikelySyllabusKey && e.syllabus_key) return e.syllabus_key === rawKey;
    if (!normTopic) return false;
    return e.syllabus_key === rawKey || normalizeTextForMatch(e.topic) === normTopic;
  });

  const recentErrorsCount = matchingRecent.length;
  const failedRetestsCount = matchingAllTime.reduce((acc, e) => acc + (failedByErrorId.get(e.id) ?? 0), 0);

  // Contar repetição da mesma subcausa nos últimos 60 dias (global ou no tópico)
  const repeatedSubReasonCount =
    subReason && reason
      ? recentErrors.filter((e) => e.reason === reason && e.sub_reason === subReason).length
      : 0;

  if (recentErrorsCount >= 4 || failedRetestsCount >= 2 || repeatedSubReasonCount >= 3) {
    return {
      level: 3,
      levelLabel: 'Nível 3 – Voltar à base',
      recentErrorsCount,
      failedRetestsCount,
      repeatedSubReasonCount,
    };
  }
  if (recentErrorsCount >= 2 || failedRetestsCount >= 1) {
    return {
      level: 2,
      levelLabel: 'Nível 2 – Reforço',
      recentErrorsCount,
      failedRetestsCount,
      repeatedSubReasonCount,
    };
  }
  return {
    level: 1,
    levelLabel: 'Nível 1 – Ajuste pontual',
    recentErrorsCount,
    failedRetestsCount,
    repeatedSubReasonCount,
  };
}

export function computeRetestDates(baseDateIso?: string): Array<{ step: 1 | 2 | 3; due_date: string }> {
  const startIso = baseDateIso && /^\d{4}-\d{2}-\d{2}$/.test(baseDateIso) ? baseDateIso : computeStudyDay(Date.now());
  return [
    { step: 1, due_date: addDaysISO(startIso, 3) },
    { step: 2, due_date: addDaysISO(startIso, 10) },
    { step: 3, due_date: addDaysISO(startIso, 30) },
  ];
}

export interface BuildProtocolInput {
  id?: number;
  area?: ExamArea | string | null;
  topic?: string | null;
  syllabus_key?: string | null;
  reason: MentorReason;
  sub_reason?: string | null;
  disciplineId?: string | null;
}

export function buildProtocol(
  target: BuildProtocolInput,
  allErrors: ErrorNote[] = [],
  retests: MentorRetest[] = [],
  syllabus: SyllabusTopicItem[] = ALL_SYLLABUS_TOPICS,
  nowMs: number = Date.now()
): MentorProtocol {
  const topicObj = getTopicByKey(target.syllabus_key, syllabus);
  const topicLabel = topicObj?.title || target.topic?.trim() || 'este assunto';
  const syllabusKey = topicObj?.key || target.syllabus_key || null;
  const playbook = getDisciplinePlaybook(topicObj?.disciplineId ?? target.disciplineId ?? target.area);
  const prerequisites = getPrerequisitesForTopic(syllabusKey, syllabus);
  const trap = syllabusKey && syllabusKey in MENTOR_TOPIC_TRAPS ? MENTOR_TOPIC_TRAPS[syllabusKey] : null;

  const reason = target.reason;
  const subReason = target.sub_reason || defaultSubReasonFor(reason);
  const subReasonLabel = getSubReasonLabel(reason, subReason);

  const levelInfo = computeMentorLevel(
    syllabusKey || topicLabel,
    allErrors,
    retests,
    reason,
    subReason,
    nowMs
  );

  const batteryMultiplier = levelInfo.level === 2 ? 2 : levelInfo.level === 3 ? 2 : 1;
  const primaryPrereq = prerequisites[0] ?? null;

  let title = '';
  let why = '';
  const steps: MentorAction[] = [];

  if (reason === 'lacuna' && subReason === 'nao_estudado') {
    const qMin = 8 * batteryMultiplier;
    const qMax = 12 * batteryMultiplier;
    title = `Lacuna: construir base de ${topicLabel}`;
    why = 'Você ainda não consolidou a teoria desse tópico; atacar só ele agora evita perder tempo lendo um capítulo inteiro.';
    steps.push(
      {
        id: 'study_focus',
        label: `Estudar a teoria só de "${topicLabel}" (25–40 min com timer)`,
        detail: 'Não leia o capítulo inteiro: foque apenas no conceito e nos exemplos ligados ao que a questão cobrou.',
        estimatedMin: 35,
        kind: 'timer',
        suggestedMinutes: 35,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'practice_easy_med',
        label: `Fazer ${qMin}–${qMax} questões fáceis → médias do tópico`,
        detail: 'Comece com questões diretas para validar a regra antes de enfrentar textos longos.',
        estimatedMin: 25 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qMax,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'summary_5_lines',
        label: 'Escrever resumo de 5 linhas: "quando usar / como reconhecer na prova"',
        detail: 'Anote as palavras do enunciado que funcionam como gatilho para lembrar dessa teoria.',
        estimatedMin: 8,
        kind: 'manual',
      },
      {
        id: 'content_review',
        label: 'Agendar revisão espaçada do conteúdo',
        detail: 'Garante que você retome esse assunto antes de esfriar na memória.',
        estimatedMin: 2,
        kind: 'content_review',
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'retest_d3',
        label: 'Refazer a questão original em D+3 sem olhar o gabarito',
        detail: 'Só a retomada ativa prova que a lacuna fechou de verdade.',
        estimatedMin: 5,
        kind: 'retest',
      }
    );
  } else if (reason === 'lacuna' && subReason === 'esqueci') {
    const qCount = 5 * batteryMultiplier;
    title = `Lacuna: reativar memória de ${topicLabel}`;
    why = 'Você já estudou esse conteúdo antes, mas faltou lembrança rápida da fórmula, conceito ou data na hora H.';
    steps.push(
      {
        id: 'flashcard_trigger',
        label: 'Criar flashcard com fórmula/conceito + gatilho do enunciado',
        detail: 'Na frente: a pista da questão; no verso: a fórmula ou o conceito exato que faltou.',
        estimatedMin: 4,
        kind: 'flashcard',
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'practice_quick',
        label: `Resolver ${qCount} questões rápidas do tópico`,
        detail: 'Teste de recuperação imediata sem consultar anotações.',
        estimatedMin: 15 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qCount,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'content_review',
        label: 'Agendar revisão espaçada do conteúdo',
        detail: 'Mantém a curva de retenção alta até o próximo simulado.',
        estimatedMin: 2,
        kind: 'content_review',
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'retest_d3',
        label: 'Refazer esta questão em D+3 sem consulta',
        detail: 'Se acertar em D+10 e D+30 também, o assunto estará consolidado.',
        estimatedMin: 5,
        kind: 'retest',
      }
    );
  } else if (reason === 'lacuna' && subReason === 'nao_apliquei') {
    const qMin = 6 * batteryMultiplier;
    const qMax = 10 * batteryMultiplier;
    title = `Lacuna: aplicação de ${topicLabel}`;
    why = 'A teoria já estava no caderno, mas faltou traduzir a situação da prova para a ferramenta certa.';
    steps.push(
      {
        id: 'write_reasoning',
        label: 'Escrever o raciocínio da resolução passo a passo com suas palavras',
        detail: 'Não copie cálculos: descreva a sequência lógica de decisões que resolve o problema.',
        estimatedMin: 7,
        kind: 'manual',
      },
      {
        id: 'practice_context',
        label: `Resolver ${qMin}–${qMax} questões do mesmo estilo de aplicação`,
        detail: 'Treine identificar como a banca contextualiza esse tópico na prática.',
        estimatedMin: 20 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qMax,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'recognition_pattern',
        label: 'Registrar o padrão de reconhecimento no card do erro',
        detail: 'Anote quais pistas do enunciado denunciam que é hora de aplicar essa ferramenta.',
        estimatedMin: 4,
        kind: 'manual',
      },
      {
        id: 'retest_d3',
        label: 'Refazer a questão original em D+3 sem olhar o caderno',
        detail: 'Validação prática do padrão de reconhecimento.',
        estimatedMin: 5,
        kind: 'retest',
      }
    );
  } else if (reason === 'lacuna' && subReason === 'base_fraca') {
    const qPre = 5 * batteryMultiplier;
    const qMain = 5 * batteryMultiplier;
    title = `Lacuna de base antes de ${topicLabel}`;
    why = 'O travamento não está no conteúdo avançado, mas em um pré-requisito anterior que precisa estar firme.';
    steps.push(
      {
        id: 'identify_prereq',
        label: primaryPrereq
          ? `Revisar o pré-requisito sugerido: ${primaryPrereq.title}`
          : 'Identificar qual pré-requisito travou (fração, potência, leitura gráfica ou vocabulário)',
        detail: 'Sem fechar o degrau anterior, o tópico atual volta a travar na próxima prova.',
        estimatedMin: 5,
        kind: primaryPrereq ? 'topic' : 'manual',
        targetSyllabusKey: primaryPrereq?.key ?? syllabusKey,
        prerequisiteKey: primaryPrereq?.key ?? null,
        prerequisiteTitle: primaryPrereq?.title ?? null,
      },
      {
        id: 'study_prereq_timer',
        label: 'Estudar o pré-requisito primeiro (20–30 min focados)',
        detail: 'Bloco curto e direto só na habilidade de base.',
        estimatedMin: 25,
        kind: 'timer',
        suggestedMinutes: 25,
        targetSyllabusKey: primaryPrereq?.key ?? syllabusKey,
      },
      {
        id: 'practice_bridge',
        label: `Fazer ${qPre} questões do pré-requisito + ${qMain} de ${topicLabel}`,
        detail: 'Ponte progressiva para sentir segurança ao voltar ao tema principal.',
        estimatedMin: 20 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qPre + qMain,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'retest_d3',
        label: 'Refazer a questão em D+3 cronometrada',
        detail: 'Confirma que a base deixou de ser obstáculo.',
        estimatedMin: 5,
        kind: 'retest',
      }
    );
  } else if (reason === 'desatencao' && subReason === 'comando') {
    title = 'Desatenção: leitura do comando da questão';
    why = 'Você sabia o conteúdo, mas respondeu a uma pergunta diferente da que o comando pediu.';
    steps.push(
      {
        id: 'rule_comando',
        label: 'Criar regra de prova: "Circule o comando e palavras EXCETO / INCORRETA / NÃO antes das alternativas"',
        detail: 'Transforme em hábito obrigatório antes de começar a avaliar as letras.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: 'Circule o comando e as palavras EXCETO / INCORRETA / NÃO antes de ler as alternativas.',
      },
      {
        id: 'flashcard_trap',
        label: 'Criar flashcard da questão destacando a pegadinha do comando',
        detail: 'Treina o olhar para perceber inversões de comando sob pressão.',
        estimatedMin: 4,
        kind: 'flashcard',
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'retest_d3',
        label: 'Refazer em D+3 aplicando a técnica de sublinhar o comando',
        detail: 'Conferência rápida para consolidar o hábito.',
        estimatedMin: 4,
        kind: 'retest',
      }
    );
  } else if (reason === 'desatencao' && (subReason === 'conta' || subReason === 'unidade')) {
    const ruleText =
      subReason === 'unidade'
        ? 'Confira unidade, prefixo (k, m, μ) e escala da resposta antes de marcar no gabarito.'
        : 'Estime a ordem de grandeza e confira sinais e vírgulas antes de marcar a resposta.';
    title = subReason === 'unidade' ? 'Desatenção: conversão de unidade ou escala' : 'Desatenção: erro de conta ou sinal';
    why = 'Você montou o raciocínio certo e entregou o ponto na etapa mecânica de cálculo ou unidade.';
    steps.push(
      {
        id: 'rule_conta_unidade',
        label: `Criar regra de prova: "${ruleText}"`,
        detail: 'Checagem rápida de 5 segundos antes de fechar a questão.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      },
      {
        id: 'clean_sheet_redo',
        label: 'Refazer a conta em folha limpa e circular a linha exata onde errou',
        detail: 'Identificar se o erro costuma acontecer na multiplicação, sinal negativo, vírgula ou conversão.',
        estimatedMin: 5,
        kind: 'manual',
      },
      {
        id: 'drill_10',
        label: `Fazer treino curto de ${10 * batteryMultiplier} contas/conversões do mesmo tipo (${5 * batteryMultiplier} min)`,
        detail: 'Treino cirúrgico de precisão numérica sem pressão de texto longo.',
        estimatedMin: 5 * batteryMultiplier,
        kind: 'timer',
        suggestedMinutes: 5 * batteryMultiplier,
      }
    );
  } else if (reason === 'desatencao' && subReason === 'marcacao') {
    const ruleText = 'Transcreva para o gabarito em blocos de 5–10 questões falando número + letra.';
    title = 'Desatenção: transcrição para o gabarito';
    why = 'Você resolveu a questão corretamente no caderno, mas perdeu ponto na passagem final de letra.';
    steps.push(
      {
        id: 'rule_marcacao',
        label: `Criar regra de prova: "${ruleText}"`,
        detail: 'Evita pular linha ou preencher no bloco errado no final da prova.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      },
      {
        id: 'plan_transcription',
        label: 'Definir no próximo simulado o momento exato da transcrição (ex.: aos 15 min finais de cada bloco)',
        detail: 'Deixar tudo para os últimos 3 minutos é a principal causa de erro de marcação.',
        estimatedMin: 3,
        kind: 'manual',
      }
    );
  } else if (reason === 'desatencao' && subReason === 'pressa') {
    const ruleText = 'Questão que parece fácil demais: releia o comando uma vez antes de marcar.';
    title = 'Desatenção: resposta apressada sem conferência';
    why = 'A sensação de facilidade gerou confiança excessiva e impediu uma checagem de 5 segundos.';
    steps.push(
      {
        id: 'rule_pressa',
        label: `Criar regra de prova: "${ruleText}"`,
        detail: 'Pontos fáceis valem ouro na TRI — merecem 5 segundos de confirmação.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      },
      {
        id: 'flag_easy',
        label: 'Sinalizada como erro em questão fácil (atenção dobrada em pontos da TRI)',
        detail: 'O Mentor registra esse alerta para proteger sua coerência na prova.',
        estimatedMin: 1,
        kind: 'manual',
      }
    );
  } else if (reason === 'interpretacao' && subReason === 'texto_base') {
    const qCount = 5 * batteryMultiplier;
    title = `Interpretação: leitura do texto-base em ${topicLabel}`;
    why = 'Você dominava o assunto, mas perdeu o fio condutor do texto ou da pergunta central.';
    steps.push(
      {
        id: 'rewrite_command',
        label: 'Reescrever o comando com suas palavras em 1 linha',
        detail: 'Se você consegue resumir o que a questão quer em 1 frase, já eliminou metade das armadilhas.',
        estimatedMin: 4,
        kind: 'manual',
      },
      {
        id: 'underline_proof',
        label: 'Sublinhar no texto-base as 2–3 frases que sustentam a resposta certa',
        detail: 'Treine achar a evidência concreta em vez de ir por "sensação".',
        estimatedMin: 5,
        kind: 'manual',
      },
      {
        id: 'practice_phrase_proof',
        label: `Treinar ${qCount} questões da mesma área focando em "achar a frase-prova"`,
        detail: 'Prática deliberada de ancoragem no texto antes de marcar.',
        estimatedMin: 15 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qCount,
        targetSyllabusKey: syllabusKey,
      }
    );
  } else if (reason === 'interpretacao' && subReason === 'grafico_tabela') {
    const qCount = 5 * batteryMultiplier;
    title = `Interpretação: leitura de gráfico, tabela ou imagem`;
    why = 'O conteúdo estava claro, mas faltou ler eixos, escalas ou legendas com método antes de calcular.';
    steps.push(
      {
        id: 'describe_aloud',
        label: 'Descrever o gráfico em voz alta: título, eixos, unidades e tendência geral',
        detail: 'Só passe para os números depois de confirmar o que está no eixo X e no eixo Y.',
        estimatedMin: 4,
        kind: 'manual',
      },
      {
        id: 'practice_graphs',
        label: `Resolver ${qCount} questões com gráficos/tabelas do mesmo padrão`,
        detail: 'Foque em comparar escalas, variações e legendas visuais.',
        estimatedMin: 15 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qCount,
        targetSyllabusKey: syllabusKey,
      },
      {
        id: 'rule_graph',
        label: 'Criar regra de prova: "Leia título, eixos e unidades antes dos números"',
        detail: 'Bloqueia o erro clássico de confundir valor absoluto com porcentagem ou eixo truncado.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: 'Leia título, eixos, legenda e unidades do gráfico/tabela antes de olhar os números.',
      }
    );
  } else if (reason === 'interpretacao' && subReason === 'distrator') {
    title = `Interpretação: diferenciar resposta certa × distrator`;
    why = 'Você chegou entre duas alternativas, mas o distrator usou meia-verdade para atrair sua escolha.';
    steps.push(
      {
        id: 'explain_why_wrong',
        label: 'Escrever por que a alternativa que você marcou estava errada (campo "Por que estava errada")',
        detail: 'Nomeie a falha do distrator: extrapolação, redução parcial, troca de causa/efeito ou termo absoluto.',
        estimatedMin: 4,
        kind: 'manual',
      },
      {
        id: 'explain_insight',
        label: 'Registrar o critério exato que diferenciava a alternativa certa',
        detail: 'Fica salvo como sacada-chave para questões irmãs no futuro.',
        estimatedMin: 3,
        kind: 'manual',
      },
      {
        id: 'flashcard_distrator',
        label: 'Criar flashcard "alternativa certa × distrator"',
        detail: 'Treina seu cérebro a reconhecer o padrão de pegadinha da banca.',
        estimatedMin: 4,
        kind: 'flashcard',
        targetSyllabusKey: syllabusKey,
      }
    );
  } else if (reason === 'interpretacao' && subReason === 'extrapolei') {
    const qCount = 5 * batteryMultiplier;
    title = `Interpretação: conter extrapolação fora do texto`;
    why = 'Você marcou uma informação plausível no mundo real, mas que não estava sustentada pelo texto da questão.';
    steps.push(
      {
        id: 'rule_extrapolei',
        label: 'Criar regra de prova: "A resposta tem que estar sustentada no texto, não no que eu sei por fora"',
        detail: 'Verdade externa sem lastro no enunciado é o distrator nº 1 em Humanas e Linguagens.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: 'A resposta tem que estar sustentada no texto, não no que eu sei por fora.',
      },
      {
        id: 'practice_elimination',
        label: `Treino de eliminação em ${qCount} questões: justificar por que cada errada sai do texto`,
        detail: 'Marque em 1 palavra o motivo de descarte de cada alternativa falsa.',
        estimatedMin: 18 * batteryMultiplier,
        kind: 'practice',
        suggestedQuestions: qCount,
        targetSyllabusKey: syllabusKey,
      }
    );
  } else if (reason === 'tempo' && (subReason === 'chute_tempo' || subReason === 'preso')) {
    const ruleText =
      subReason === 'preso'
        ? 'Teto de 3 min por questão difícil: travou, circula com estrela, marca provisória e volta depois.'
        : 'Reserve os 15 min finais para gabarito e revisão de pendentes; faça triagem rápida nas difíceis.';
    title = subReason === 'preso' ? 'Tempo: desbloquear questão trava-prova' : 'Tempo: gerir ritmo para não chutar no fim';
    why = 'Você tinha capacidade para resolver, mas o relógio e a gestão de minutos na prova comprometeram o ponto.';
    steps.push(
      {
        id: 'review_splits',
        label: 'Conferir o ritmo por área nos splits do simulado',
        detail: 'Veja qual bloco consumiu minutos extras e empurrou esta questão para o aperto.',
        estimatedMin: 4,
        kind: 'manual',
      },
      {
        id: 'rule_tempo',
        label: `Criar regra de prova: "${ruleText}"`,
        detail: 'Protege dezenas de questões fáceis e médias que ficam para trás quando você trava.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      },
      {
        id: 'timed_redo',
        label: 'Refazer a questão cronometrada (meta: até 3 min no timer)',
        detail: 'Treine identificar rapidamente qual dado abre o caminho da resolução.',
        estimatedMin: 4,
        kind: 'timer',
        suggestedMinutes: 4,
      }
    );
  } else if (reason === 'tempo' && subReason === 'ordem') {
    const ruleText = 'Começar o simulado pela área mais forte para ganhar ritmo e confiança na 1ª hora.';
    title = 'Tempo: ajustar ordem de resolução da prova';
    why = 'Atacar primeiro as áreas que drenam mais energia reduziu seu rendimento nas questões seguintes.';
    steps.push(
      {
        id: 'plan_order',
        label: 'Definir sua ordem fixa de áreas e pausas para o próximo simulado (em 2 rodadas: fáceis → difíceis)',
        detail: '1ª passada só para garantir fáceis e médias; 2ª passada para as longas.',
        estimatedMin: 5,
        kind: 'manual',
      },
      {
        id: 'rule_ordem',
        label: `Salvar como regra de prova: "${ruleText}"`,
        detail: 'Ter roteiro definido antes da prova economiza energia mental.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      }
    );
  } else {
    // tempo / cansaco (e qualquer fallback)
    const ruleText = 'Pausa ativa de 60s, hidratação e lanche leve a cada 90 min de prova para evitar queda cognitiva.';
    title = 'Tempo e resistência: controlar fadiga na reta final';
    why = 'A perda de foco aconteceu pelo desgaste acumulado nas últimas horas, não por desconhecimento.';
    steps.push(
      {
        id: 'endurance_plan',
        label: 'Planejar próximo treino completo no horário real da prova (checar sono/fadiga no Diagnóstico Pós-Prova)',
        detail: 'Cruze sono da véspera e carga horária para chegar inteiro na última hora de exame.',
        estimatedMin: 5,
        kind: 'manual',
      },
      {
        id: 'rule_cansaco',
        label: `Criar regra de prova: "${ruleText}"`,
        detail: 'Micro-pausas planejadas recuperam a atenção de leitura na segunda metade da prova.',
        estimatedMin: 2,
        kind: 'rule',
        suggestedRuleText: ruleText,
      }
    );
  }

  // Escalonamento Nível 2 e Nível 3 — enriquecimentos automáticos obrigatórios
  if (levelInfo.level === 2) {
    if (!steps.some((s) => s.kind === 'content_review') && syllabusKey) {
      steps.push({
        id: 'l2_mandatory_review',
        label: 'Revisão espaçada obrigatória (Nível 2 – Reforço)',
        detail: 'Como este erro voltou em menos de 60 dias, agende a revisão espaçada do conteúdo agora.',
        estimatedMin: 2,
        kind: 'content_review',
        targetSyllabusKey: syllabusKey,
      });
    }
  } else if (levelInfo.level === 3) {
    title = `Reconstrução (Nível 3): ${topicLabel}`;
    if (reason === 'desatencao') {
      why = `A mesma subcausa (${subReasonLabel || subReason}) se repetiu ${levelInfo.repeatedSubReasonCount}x em 60 dias. Hora de reforçar sua regra anti-erro no topo do checklist.`;
    } else {
      why = `Esse ponto se repetiu (${levelInfo.recentErrorsCount} erros em 60d${levelInfo.failedRetestsCount > 0 ? ` e ${levelInfo.failedRetestsCount} reteste(s) falhado(s)` : ''}). O protocolo virou reconstrução completa da base.`;
    }

    const extraSteps: MentorAction[] = [];
    if (primaryPrereq && !steps.some((s) => s.prerequisiteKey === primaryPrereq.key)) {
      extraSteps.push({
        id: 'l3_prereq',
        label: `Voltar ao pré-requisito obrigatório: ${primaryPrereq.title}`,
        detail: 'Nível 3 detectado: reconstrua o fundamento antes de insistir em novas questões desse tópico.',
        estimatedMin: 25,
        kind: 'topic',
        targetSyllabusKey: primaryPrereq.key,
        prerequisiteKey: primaryPrereq.key,
        prerequisiteTitle: primaryPrereq.title,
      });
    }
    if (!steps.some((s) => s.kind === 'timer')) {
      extraSteps.push({
        id: 'l3_rebuild_timer',
        label: `Reconstruir "${topicLabel}" do zero (35 min no timer)`,
        detail: 'Separe um bloco exclusivo nesta semana no seu cronograma para refazer teoria + base.',
        estimatedMin: 35,
        kind: 'timer',
        suggestedMinutes: 35,
        targetSyllabusKey: syllabusKey,
      });
    }
    if (!steps.some((s) => s.kind === 'content_review') && syllabusKey) {
      extraSteps.push({
        id: 'l3_content_review',
        label: 'Agendar ciclo de revisão espaçada de reconstrução',
        detail: 'Acompanhamento próximo para impedir nova recaída em 60 dias.',
        estimatedMin: 2,
        kind: 'content_review',
        targetSyllabusKey: syllabusKey,
      });
    }
    extraSteps.push({
      id: 'l3_schedule_block',
      label: 'Reservar bloco fixo no Cronograma da semana para este assunto',
      detail: 'Erros recorrentes de Nível 3 não se resolvem só no fim do simulado: pedem espaço na semana.',
      estimatedMin: 5,
      kind: 'manual',
    });
    steps.unshift(...extraSteps);
  }

  return {
    title,
    why,
    level: levelInfo.level,
    levelLabel: levelInfo.levelLabel,
    recentErrorsCount: levelInfo.recentErrorsCount,
    failedRetestsCount: levelInfo.failedRetestsCount,
    repeatedSubReasonCount: levelInfo.repeatedSubReasonCount,
    reason,
    sub_reason: subReason,
    sub_reason_label: subReasonLabel,
    steps,
    playbook,
    trap,
    prerequisites,
  };
}

function defaultSubReasonFor(reason: MentorReason): string {
  if (reason === 'lacuna') return 'nao_apliquei';
  if (reason === 'desatencao') return 'pressa';
  if (reason === 'interpretacao') return 'texto_base';
  return 'chute_tempo';
}

const PRIORITY_TAG_WEIGHT: Record<string, number> = {
  essencial: 1.0,
  alta: 0.8,
  media: 0.6,
  complementar: 0.4,
};

export function computeGlobalPriorities(
  allErrors: ErrorNote[],
  retests: MentorRetest[] = [],
  syllabus: SyllabusTopicItem[] = ALL_SYLLABUS_TOPICS,
  limit = 5
): MentorPriorityItem[] {
  const topicMap = new Map(syllabus.map((t) => [t.key, t]));
  const activeErrors = allErrors.filter((e) => !e.deleted_at && e.resolved !== 1);
  if (activeErrors.length === 0) return [];

  const buckets = new Map<
    string,
    {
      key: string | null;
      title: string;
      discipline: string | null;
      board: ExamBoard | null;
      errors: ErrorNote[];
      actionableErrors: ErrorNote[];
    }
  >();

  for (const err of activeErrors) {
    const topicMeta = err.syllabus_key ? topicMap.get(err.syllabus_key) : undefined;
    const bucketKey = topicMeta?.key || `topic:${normalizeTextForMatch(err.topic) || err.area}`;
    const existing = buckets.get(bucketKey);
    const isContentCause = err.reason === 'lacuna' || err.reason === 'interpretacao';
    if (existing) {
      existing.errors.push(err);
      if (isContentCause) existing.actionableErrors.push(err);
    } else {
      buckets.set(bucketKey, {
        key: topicMeta?.key ?? err.syllabus_key ?? null,
        title: topicMeta?.title || err.topic || 'Tópico sem título',
        discipline: topicMeta?.discipline ?? null,
        board: topicMeta?.board ?? deriveBoardFromError(err.area, err.board, err.exam_board),
        errors: [err],
        actionableErrors: isContentCause ? [err] : [],
      });
    }
  }

  const ranked: MentorPriorityItem[] = [];
  for (const bucket of buckets.values()) {
    const topicMeta = bucket.key ? topicMap.get(bucket.key) : undefined;
    const tagWeight = topicMeta?.priorityTag ? PRIORITY_TAG_WEIGHT[topicMeta.priorityTag] ?? 0.6 : 0.6;
    const pctBoost =
      topicMeta && (topicMeta.percent || topicMeta.macroPercent)
        ? Math.min(1.5, 1 + ((topicMeta.percent ?? topicMeta.macroPercent ?? 0) / 100))
        : 1;
    const incidenceWeight = Number((tagWeight * pctBoost).toFixed(2));

    const lv = computeMentorLevel(bucket.key || bucket.title, allErrors, retests);
    const levelBonus = lv.level === 3 ? 1.5 : lv.level === 2 ? 0.6 : 0;
    const baseCount = bucket.actionableErrors.length > 0 ? bucket.actionableErrors.length : bucket.errors.length * 0.5;
    const score = Number((baseCount * incidenceWeight + levelBonus).toFixed(2));

    ranked.push({
      key: bucket.key,
      title: bucket.title,
      discipline: bucket.discipline,
      board: bucket.board,
      errorCount: bucket.errors.length,
      recentErrorCount: lv.recentErrorsCount,
      level: lv.level,
      incidenceWeight,
      percent: topicMeta?.percent ?? null,
      priorityTag: topicMeta?.priorityTag ?? null,
      score,
    });
  }

  ranked.sort((a, b) => b.score - a.score || b.errorCount - a.errorCount || a.title.localeCompare(b.title));
  return ranked.slice(0, limit);
}

export interface BuildCorrectionSummaryOptions {
  newRulesCount?: number;
  reinforcedRulesCount?: number;
  retestsScheduledCount?: number;
  previousExam?: { id: number; name: string; date: string; errors: ErrorNote[] } | null;
  retests?: MentorRetest[];
}

export function buildCorrectionSummary(
  exam: Pick<Exam, 'id' | 'name' | 'date' | 'exam_board'>,
  examErrors: ErrorNote[],
  fragileHits: MentorFragileHit[],
  allErrorsHistory: ErrorNote[],
  syllabus: SyllabusTopicItem[] = ALL_SYLLABUS_TOPICS,
  opts: BuildCorrectionSummaryOptions = {}
): MentorCorrectionSummary {
  const activeExamErrors = examErrors.filter((e) => !e.deleted_at);
  const totalErrors = activeExamErrors.length;

  const counts: Record<MentorReason, number> = {
    desatencao: 0,
    lacuna: 0,
    interpretacao: 0,
    tempo: 0,
  };
  for (const err of activeExamErrors) {
    if (err.reason in counts) {
      counts[err.reason] += 1;
    }
  }

  const recoverablePointsCount = counts.desatencao + counts.tempo;
  const recoverableMessage =
    recoverablePointsCount > 0
      ? `Você deixou ${recoverablePointsCount} ${recoverablePointsCount === 1 ? 'questão' : 'questões'} na mesa por atenção, marcação ou tempo — sem precisar estudar nenhum conteúdo novo.`
      : totalErrors > 0
        ? 'Seus erros desta prova foram concentrados em conteúdo ou interpretação — excelente clareza para estudar com precisão.'
        : 'Nenhum erro catalogado nesta prova até o momento.';

  const reasonOrder: MentorReason[] = ['desatencao', 'lacuna', 'interpretacao', 'tempo'];
  const causeDistribution = reasonOrder.map((reason) => {
    const count = counts[reason];
    const pct = totalErrors > 0 ? Math.round((count / totalErrors) * 100) : 0;
    const meta = MENTOR_REASON_META[reason];
    return {
      reason,
      label: meta.short,
      count,
      pct,
      color: meta.color,
    };
  });

  // Top 3 prioridades desta correção combinando erros de lacuna/interpretação desta prova + histórico + incidência
  const topicMap = new Map(syllabus.map((t) => [t.key, t]));
  const historyActive = allErrorsHistory.filter((e) => !e.deleted_at);
  const retests = opts.retests ?? [];
  const topicBuckets = new Map<
    string,
    {
      key: string | null;
      title: string;
      discipline: string | null;
      board: ExamBoard | null;
      examContentErrors: number;
      examTotalErrors: number;
    }
  >();

  for (const err of activeExamErrors) {
    const meta = err.syllabus_key ? topicMap.get(err.syllabus_key) : undefined;
    const bucketKey = meta?.key || `topic:${normalizeTextForMatch(err.topic) || err.area}`;
    const isContent = err.reason === 'lacuna' || err.reason === 'interpretacao';
    const cur = topicBuckets.get(bucketKey);
    if (cur) {
      cur.examTotalErrors += 1;
      if (isContent) cur.examContentErrors += 1;
    } else {
      topicBuckets.set(bucketKey, {
        key: meta?.key ?? err.syllabus_key ?? null,
        title: meta?.title || err.topic || 'Tópico da questão',
        discipline: meta?.discipline ?? null,
        board: meta?.board ?? exam.exam_board ?? 'ENEM',
        examContentErrors: isContent ? 1 : 0,
        examTotalErrors: 1,
      });
    }
  }

  const topPriorities: MentorPriorityItem[] = [];
  for (const b of topicBuckets.values()) {
    const meta = b.key ? topicMap.get(b.key) : undefined;
    const historyMatches = historyActive.filter((e) =>
      b.key ? e.syllabus_key === b.key : normalizeTextForMatch(e.topic) === normalizeTextForMatch(b.title)
    );
    const historyContentCount = historyMatches.filter((e) => e.reason === 'lacuna' || e.reason === 'interpretacao').length;
    const effectiveErrors = Math.max(b.examContentErrors, historyContentCount > 0 ? b.examContentErrors + historyContentCount * 0.5 : b.examTotalErrors * 0.4);
    const tagWeight = meta?.priorityTag ? PRIORITY_TAG_WEIGHT[meta.priorityTag] ?? 0.6 : 0.6;
    const pctMultiplier = meta && (meta.percent ?? meta.macroPercent) ? 1 + (meta.percent ?? meta.macroPercent ?? 0) / 100 : 1;
    const incidenceWeight = Number((tagWeight * pctMultiplier).toFixed(2));
    const lv = computeMentorLevel(b.key || b.title, historyActive, retests);
    const levelBonus = lv.level === 3 ? 1.5 : lv.level === 2 ? 0.6 : 0;
    const score = Number((effectiveErrors * incidenceWeight + levelBonus).toFixed(2));

    topPriorities.push({
      key: b.key,
      title: b.title,
      discipline: b.discipline,
      board: b.board,
      errorCount: Math.max(b.examTotalErrors, historyMatches.length),
      recentErrorCount: lv.recentErrorsCount,
      level: lv.level,
      incidenceWeight,
      percent: meta?.percent ?? null,
      priorityTag: meta?.priorityTag ?? null,
      score,
    });
  }
  topPriorities.sort((a, b) => b.score - a.score || b.errorCount - a.errorCount);
  const top3Priorities = topPriorities.slice(0, 3);

  // Comparação com simulado anterior do mesmo tipo/banca
  let comparisonWithPrevious: MentorCorrectionSummary['comparisonWithPrevious'] = null;
  if (opts.previousExam && opts.previousExam.errors.length > 0 && totalErrors > 0) {
    const prevActive = opts.previousExam.errors.filter((e) => !e.deleted_at);
    const prevDes = prevActive.filter((e) => e.reason === 'desatencao').length;
    const prevPct = prevActive.length > 0 ? Math.round((prevDes / prevActive.length) * 100) : 0;
    const currPct = Math.round((counts.desatencao / totalErrors) * 100);
    const deltaPct = currPct - prevPct;
    const message =
      deltaPct < 0
        ? `A proporção de desatenção caiu ${Math.abs(deltaPct)} p.p. em relação a "${opts.previousExam.name}" (${prevPct}% → ${currPct}%).`
        : deltaPct > 0
          ? `A proporção de desatenção subiu ${deltaPct} p.p. em relação a "${opts.previousExam.name}" (${prevPct}% → ${currPct}%). Vale reler suas regras antes da próxima prova.`
          : `A proporção de desatenção ficou igual à de "${opts.previousExam.name}" (${currPct}%).`;
    comparisonWithPrevious = {
      previousExamId: opts.previousExam.id,
      previousExamName: opts.previousExam.name,
      previousExamDate: opts.previousExam.date,
      prevDesatencaoPct: prevPct,
      currentDesatencaoPct: currPct,
      deltaPct,
      message,
    };
  }

  // Sugestões editáveis de "3 metas para o próximo simulado"
  const suggestedGoals: string[] = [];
  if (top3Priorities[0]) {
    suggestedGoals.push(`Fechar a prioridade nº 1: revisar "${top3Priorities[0].title}" e cumprir a bateria recomendada.`);
  } else {
    suggestedGoals.push('Fazer uma bateria dirigida de 10 questões na área com mais erros antes da próxima prova.');
  }
  if (recoverablePointsCount > 0) {
    suggestedGoals.push(
      `Ler o checklist de regras antes do próximo simulado para recuperar pelo menos ${Math.max(1, Math.ceil(recoverablePointsCount / 2))} ponto(s) de atenção/tempo.`
    );
  } else if (fragileHits.length > 0) {
    suggestedGoals.push(`Revisar os ${fragileHits.length} acertos frágeis marcados com dúvida ou chute até sexta-feira.`);
  } else {
    suggestedGoals.push('Manter o método de triagem em 2 rodadas (garantir fáceis primeiro e marcar as travadas).');
  }
  suggestedGoals.push('Completar todos os retestes de D+3 sem consultar a resolução antes de partir para um novo simulado.');

  return {
    recoverablePointsCount,
    recoverableMessage,
    totalErrors,
    fragileHitsCount: fragileHits.filter((f) => !f.deleted_at).length,
    causeDistribution,
    topPriorities: top3Priorities,
    newRulesCount: opts.newRulesCount ?? 0,
    reinforcedRulesCount: opts.reinforcedRulesCount ?? 0,
    retestsScheduledCount: opts.retestsScheduledCount ?? 0,
    comparisonWithPrevious,
    suggestedGoals,
  };
}

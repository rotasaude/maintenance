# Rota Saúde — Manutenção

Frontend do **mantenedor**, o superusuário técnico do Rota Saúde. Consulta e
altera configuração e dados operacionais de **todas as cidades** de um ambiente
sem entrar em cada uma. Fala com a API de manutenção do `api` (GraphQL mais
sessão REST).

Vite + React + TypeScript + React Query + GraphQL Codegen, no mesmo molde dos
outros frontends do monorepo. Spec em `rotasaude/docs`:
`superpowers/specs/2026-09-17-maintenance-graphql-api-design.md` e
`2026-09-18-maintenance-frontend-design.md`.

## Papel no ecossistema

| App | Quem usa | Alcance |
|---|---|---|
| **maintenance** (este) | Mantenedor (superusuário) | Todas as cidades, só em development/staging |
| `admin` | Operador da plataforma | Catálogo de cidades, provisionamento, entrada nas cidades via grant |
| `dashboard` | Equipe da prefeitura | Uma cidade (`<cidade>.rotasaude.app/dashboard/`) |
| `wpda` | Cidadão | Uma cidade (`<cidade>.rotasaude.app/wpda/`) |

É irmã da tela `/maintenance` do Rails, que só existe em development e não
autentica. Esta app foi feita para rodar num staging exposto à internet, então
a autenticação é obrigatória e carrega todo o risco.

**Produção fica de fora** até ter decisão própria.

### O que o superusuário pode e não pode

- Tem um papel único e total: **pula a autorização** (papéis e memberships),
  **mas não as regras de domínio** dos commands. A regra dos quatro olhos
  continua valendo.
- **Nunca assina protocolo** e nunca concede nem convida `protocol_reviewer` ou
  `municipal_admin` (ADR 0016). Não cria quem aprova nem quem concede.
- **Não vê conteúdo de cidadão** enquanto não houver mascaramento.
- Identidade própria (`Maintainer`), separada de `Operator` e de `User`, com
  TOTP obrigatório e uso único por passo de 30 s. Rate limit, bloqueio de conta
  e limites de query no servidor.

## Telas

| Tela | O que faz |
|---|---|
| **Cidades** | Catálogo; o detalhe de cada cidade tem as abas Perfil, Protocolos, Destinatários, Contas, Contagens, Operação, Analytics e Funcionalidades. Cada aba é uma consulta própria, disparada só quando é aberta |
| **Medicamentos** | Catálogo de medicamentos da plataforma (módulo 19c): versão atual do CATMAT (classe 6505), "importar o CATMAT" (Compras.gov; diz o que entrou, mudou e saiu), "importar as listas da Anvisa" (antimicrobianos e controlados) e os itens ocultos para revisão. Vale para todas as cidades do ambiente; uma importação por vez |
| **Mantenedores** | Lista, convite e desativação. O convite só é registrado aqui; o link sai do `rake maintainer:invite` no servidor |
| **Tokens** | Tokens de serviço para automação: criação com step-up, lista e revogação. O segredo aparece **uma única vez** e sai do cache do React Query logo depois |
| **Auditoria** | Trilha de auditoria da plataforma, filtrável por mantenedor e período. Só leitura |

Login e matrícula por convite (`/invitations`) ficam fora da casca logada.

### Protocolos

A aba **Protocolos** do detalhe de cidade lista todas as versões com o estado
das assinaturas (publicação e ativação, N/2) e os revisores elegíveis da
cidade. Ela oferece só as ações que o status permite: enviar para revisão,
publicar, ativar, aposentar e reverter. Publicar, ativar, aposentar e reverter
pedem o código do autenticador; reverter pede também um motivo.

A lista mostra até 100 versões: as não aposentadas primeiro (nome asc, versão
desc) e as aposentadas por último, para que uma aposentada nunca empurre uma
versão viva para fora do teto.

Publicar e ativar só passam quando dois revisores da cidade, que não editaram a
versão, já assinaram pelo dashboard. Sem isso o botão aparece desabilitado com
o motivo. Não há editor de rascunho aqui; a autoria é do editor do dashboard.

A reversão mostra antes a versão-alvo (`revertTargetVersion`, uma previsão sem
lock) e confirma depois qual versão **de fato** passou a valer. Se as duas
divergirem, a mensagem diz as duas.

> **Ordem de deploy:** o `api` sobe **antes** do maintenance. Um build novo
> contra um api sem os campos novos quebra a consulta por validação e derruba
> a aba Protocolos inteira.

### Analytics

A aba **Analytics** do detalhe de cidade (módulo 14, ADR 0025) mostra o
estado do pipeline de consolidação da cidade (`analyticsStatus`: última
execução, quando consolidou e publicou com sucesso, último erro) e os seis
indicadores semanais que ela publicou na plataforma nas últimas 12 semanas
fechadas (`analyticsIndicators`). "Dados desatualizados" aparece quando a
última consolidação bem-sucedida tem mais de 36 h, ou nunca houve. Contagem
de 1 a 4 aparece como "oculto" (nas taxas, numerador ou denominador de 1 a 4); semana sem publicação, "sem dado".

A aba faz duas consultas próprias, nenhuma junto do topo da ficha: o estado
lê o banco da cidade, e os indicadores, a plataforma. Uma cidade
inalcançável derruba só o quadro do estado.

> **Ordem de deploy:** o `api` sobe **antes** do maintenance. Contra um api
> sem os campos do módulo 14, a validação recusa as consultas da aba
> Analytics, e só ela mostra o aviso; o topo e as outras abas seguem.

### Funcionalidades

A aba **Funcionalidades** do detalhe de cidade (módulo 16, ADR 0028) lista os
interruptores de funcionalidade da cidade (`features`): chave, descrição,
estado (desligada; ligada e utilizável; ligada, falta pré-requisito), o que
falta e a última mudança (quando e por qual mantenedor). Ligar e desligar
(`setCityFeature`) pede dois cliques: o primeiro só troca o rótulo do botão
para "confirmar: …". Ligar não exige os pré-requisitos: a funcionalidade fica
ligada, e a cidade só a usa quando o que falta for resolvido (credencial no
dashboard; modo, código IBGE e endereço do PEC no console admin). Depois do
ato, a tela diz o estado que o api devolveu.

O modo de prontuário (`recordMode`) e o código IBGE (`profile.ibgeCode`, o
mesmo da aba Perfil) aparecem só para leitura: quem os muda é o operador, no
admin. Com o banco da cidade inalcançável, a aba continua: o que falta aparece
como "banco da cidade inalcançável", o IBGE como "indisponível", e o
liga/desliga segue funcionando.

**Assinatura digital (módulo 19b).** O interruptor `digital_signature` aparece
na mesma lista e liga como os outros; ele precisa do `clinical_record` ligado
e utilizável (falta: "prontuário da atenção primária (clinical_record)
desligado"). Quando o catálogo da cidade traz `digital_signature`, a aba
mostra também o quadro **Assinatura digital — prestadores e signer**, só
leitura e da plataforma (vale para todas as cidades do ambiente): cada
prestador de certificado em nuvem (VIDaaS, BirdID, SafeID, NeoID, RemoteID),
se a credencial existe no api e como foi a última checagem; e o serviço
`signer` (no ar, versão, última atualização das LCRs — aviso com mais de
24 h). Credenciais e token nunca aparecem aqui. O interruptor
`signature_psc_mock` ("PSC simulado (desenvolvimento)") só existe fora de
produção e exige `digital_signature`; ligado, a aba e o quadro avisam que a
cidade assina com o PSC simulado, sem validade jurídica. Em produção o api
nem o oferece. Ordem de deploy: api → dashboard → maintenance; contra um api
sem o 19b o catálogo não traz `digital_signature` e o quadro nem aparece; se o
catálogo trouxer a chave mas o schema não tiver os campos (api desencontrado),
só o quadro mostra o aviso da ordem de deploy e a aba segue.

**Receita de controlado e SNCR (módulo 19d).** O interruptor
`controlled_prescriptions` ("Receita de controle especial e de antimicrobiano
(SNCR)") aparece na mesma lista e liga como os outros; ele precisa de
`clinical_documents` ligado (falta: "documentos clínicos (clinical_documents)
desligados"). Quando o catálogo da cidade traz `controlled_prescriptions`, a
aba mostra também o quadro **SNCR da Anvisa — numeração de receitas**, só
leitura e da plataforma: se a credencial do SNCR existe no api, se o api o
alcançou na última checagem (e quando) e se o SNCR simulado existe neste
ambiente. Credenciais, CNPJ da mantenedora, token e números SNCR nunca aparecem
aqui. O interruptor `sncr_mock` ("SNCR simulado (desenvolvimento)") só existe
fora de produção e exige `controlled_prescriptions`; ligado, a aba e o quadro
avisam que a cidade numera com o SNCR simulado, sem validade. Em produção o api
nem o oferece. Ordem de deploy: contracts → api → dashboard → maintenance;
contra um api sem o 19d o catálogo não traz `controlled_prescriptions` e o
quadro nem aparece; se o catálogo trouxer a chave mas o schema não tiver
`sncrStatus`, só o quadro mostra o aviso da ordem de deploy e a aba segue.

**Linha do tempo e página do PEC (módulo 20).** Os interruptores
`patient_timeline` ("Linha do tempo do paciente", sem pré-requisito) e
`pec_external_view` ("Página para os sistemas externos do PEC", exige
`patient_timeline` ligado, o modo `integrated`, a origem do PEC e a chave HMAC
gravadas) aparecem na mesma lista e ligam como os outros. Quando o catálogo da
cidade traz `pec_external_view`, a aba mostra o quadro **Página do PEC
(sistemas externos)**: a origem do PEC (`https://pec.cidade.gov.br`, sem
caminho — vai no `frame-ancestors` da página; não é o endereço do LEDI, que é
do operador no console admin; campo vazio apaga) e a chave de assinatura HMAC
que o próprio PEC gera. A chave só se grava ou troca, com o código do
autenticador do momento e confirmação de dois cliques; ela nunca volta do api
nem aparece aqui, e os campos da chave e do código ficam vazios depois. Trocar
a chave faz a página recusar as aberturas até o PEC ter a chave nova. Ordem de
deploy: api → dashboard e wpda → maintenance; contra um api sem o módulo 20 o
quadro nem aparece, e se o catálogo trouxer a chave mas o schema não tiver
`cityPecConfig`, só o quadro mostra o aviso da ordem de deploy.

**Rastreamento de exames (módulo 21a).** Os interruptores `exam_tracking`
("Rastreamento de exames", exige o modo de prontuário ligado: `record` ou `integrated`), `exam_fhir_inbound`
("Entrada de resultados por FHIR", exige `exam_tracking`), `exam_pec_bridge`
("Solicitar exames pela tela de sistemas externos do PEC", exige
`exam_tracking` e `pec_external_view`) e `fake_lab` ("Laboratório simulado",
exige `exam_fhir_inbound`) aparecem na mesma lista e ligam como os outros, com
o que falta em português. `fake_lab` só existe fora de produção; ligado, a aba
avisa que as guias do prestador simulado ganham laudo de exemplo, sem validade
clínica. Tokens FHIR dos prestadores, catálogo de exames e prestadores são do
admin municipal, no dashboard; nada disso passa por aqui. Ordem de deploy:
api → dashboard e wpda → maintenance; contra um api sem o 21a as chaves só
não aparecem.

**Laboratório municipal (módulo 21b).** Os interruptores `municipal_lab`
("Laboratório municipal", exige `exam_tracking`), `lab_hl7_inbound` ("Entrada
de resultados de aparelhos por HL7", exige `municipal_lab`) e
`fake_middleware` ("Middleware simulado", exige `lab_hl7_inbound`) aparecem na
mesma lista e ligam como os outros, com o que falta em português.
`fake_middleware` só existe fora de produção; ligado, a aba avisa que as
amostras recebidas ganham valores de exemplo pela HL7, sem validade clínica.
Tokens de middleware, exames adotados, liberadores e motivos de rejeição são
do admin municipal, no dashboard; nada disso passa por aqui. Ordem de deploy:
api → dashboard → maintenance; contra um api sem o 21b as chaves só não
aparecem.

A tela **Laboratório** do trilho mantém o catálogo-base de exames de
laboratório da plataforma (vale para todas as cidades do ambiente): exames
(SIGTAP, setor, material, recipiente, preparo), componentes (chave, LOINC,
unidade, tipo) e faixas de referência por sexo e idade em dias. Decimal com
vírgula e sem ponto de milhar. É o ponto de partida que cada laboratório adota
e ajusta: mudar aqui não altera exame já adotado nem laudo. O SDL vem do api
(`npm run schema:pull`, depois `npm run codegen`).

**Qualidade e estoque do laboratório (módulo 21c).** Os interruptores
`lab_quality_control` ("Controle de qualidade do laboratório", CIQ e CEQ) e
`lab_inventory` ("Estoque do laboratório") exigem `municipal_lab` e são
independentes entre si; aparecem na mesma lista, em todos os ambientes, e
ligam como os outros, com o que falta em português. Aparelhos, materiais e
lotes de controle, corridas, bloqueios, exceções, CEQ e estoque são do
laboratório da cidade, no dashboard; nenhum valor de controle ou de resultado
passa por aqui. Com `fake_middleware` ligado (só em development), o aviso diz
que o simulado também manda corridas de controle de exemplo e que uma corrida
reprovada de exemplo abre bloqueio de liberação. Ordem de deploy: api →
dashboard → maintenance; contra um api sem o 21c as chaves só não aparecem.

**Faturamento de procedimentos (módulo 22).** O interruptor
`procedure_billing` ("Faturamento de procedimentos (BPA)") liga o registro do
procedimento realizado com as críticas da SIGTAP, o fechamento da competência
e o arquivo do BPA Magnético. Não depende do modo de prontuário (vale com
`off`, `integrated` ou `record`), existe em todos os ambientes e não tem
simulado. Exige o código IBGE da cidade (o arquivo leva o município de
residência): a linha diz "código IBGE não preenchido" até o perfil ter o
código. A configuração do arquivo (órgão de origem e de destino, gestão) e o
papel de faturista são da cidade, no dashboard; nenhum dado de paciente nem o
arquivo passam por aqui. Ordem de deploy: api → dashboard → maintenance;
contra um api sem o 22 a chave só não aparece.

**Linhas de cuidado (módulo 23).** O interruptor `care_lines` ("Linhas de
cuidado") liga o catálogo de linhas da cidade, as sugestões a confirmar, o
painel da equipe com a busca ativa, a prévia de C2–C7 e, no wpda, a condição
declarada e "Meu acompanhamento". Exige `clinical_record` (só cidades em modo
`record`): sem ele, a linha diz "prontuário da atenção primária
(clinical_record) desligado". Existe em todos os ambientes e não tem simulado.
A tela **Linhas de cuidado** do trilho mantém o catálogo-base das seis linhas
das notas metodológicas (C2 a C7) e publica versão nova; a versão nova só vale
para a cidade que a adotar (no dashboard), e nenhuma inscrição muda até lá.
Nenhum dado de cidadão passa por aqui. Ordem de deploy: api → dashboard e wpda
→ maintenance; contra um api sem o 23, a chave não aparece e só a tela do
catálogo-base cai.

**Cadastro individual e domiciliar (módulo 24a).** O interruptor
`territory_registry` ("Cadastro individual e domiciliar") liga, no dashboard,
as microáreas das equipes, o território da equipe (domicílios, famílias e
moradores), as fichas LEDI de cadastro individual e domiciliar e a validade de
24 meses. Exige `clinical_record` (só cidades em modo `record`) e o código IBGE
e a UF da cidade: sem o prontuário, a linha diz "prontuário da atenção primária
(clinical_record) desligado"; sem IBGE ou UF, "código IBGE não preenchido" /
"UF não preenchida" (e, se faltarem depois de ligado, as fichas ficam "não
geradas"). Existe em todos os ambientes e não tem
simulado. Desligar esconde as telas e para fichas novas; o que já foi gravado
fica. Nenhum dado de cidadão passa por aqui. Ordem de deploy: api → dashboard →
maintenance; contra um api sem o 24a, a chave só não aparece.

**Visita domiciliar e atividade coletiva (módulo 24b).** O interruptor
`home_visits` ("Visita domiciliar e territorial") liga, no dashboard, a folha do
dia do ACS e dos outros agentes de campo (com a ficha LEDI de visita), as
visitas da equipe, a atribuição de microáreas pelo enfermeiro, "quem visitar",
os aparelhos do app de campo e a sincronização `/field/v1`. Exige `territory_registry`
ligado e utilizável: sem ele, ou com ele ligado sem o prontuário, o IBGE ou a
UF, a linha diz "cadastro individual e domiciliar (territory_registry) desligado
ou incompleto". O interruptor `collective_activities` ("Atividade coletiva")
liga a atividade coletiva com a ficha LEDI, sem PSE; exige `clinical_record`
(só cidades em modo `record`) e não depende do cadastro territorial. A aba não
liga nem desliga uma pela outra, nem desliga a visita quando o cadastro é
desligado. As duas existem em todos os ambientes, sem simulado.
`home_visits` vai na sessão do cidadão (o wpda não depende dele);
`collective_activities` nunca chega ao cidadão. Desligar esconde as telas e
bloqueia visita, atividade e sincronização novas; "Aparelhos de campo" continua
visível para revogar aparelho perdido (só o cadastro de aparelho novo depende do
interruptor). O que foi gravado fica (a visita realizada segue no histórico do
cidadão), e as folhas de dias anteriores ainda abertas são fechadas pelo job da
madrugada com a ficha gerada (o que foi visitado segue para o PEC). Microáreas,
atribuições e aparelhos são da cidade, no dashboard; nenhum dado de cidadão nem
token de aparelho passa por aqui. Ordem de deploy: api → dashboard → wpda →
maintenance; contra um api sem o 24b, as chaves só não aparecem.
Na tela **Linhas de cuidado**, a boa prática ganha **Intervalo mínimo entre
registros (dias)** (`min_gap_days`, de 1 a 365): dois registros só contam com
esse intervalo. A versão nova do catálogo-base (runbook do módulo, spec §7) põe
30 dias na `c5_d` e o texto para o cidadão "Visitas do agente de saúde" nas seis
práticas de visita do ACS; publicar não muda nenhuma cidade até ela adotar no
dashboard. A fonte "visita do ACS" passa a ser acompanhada nas cidades com
`home_visits` ligado e utilizável.

**Vigilância epidemiológica (módulo 25).** O interruptor `surveillance`
("Vigilância epidemiológica") liga, no dashboard, a fila da vigilância
municipal, a notificação manual, a notificação negativa semanal, os relatórios
e o painel por bairro e semana epidemiológica; com `clinical_record` também
ligado, a consulta sugere notificar quando um CID ou CIAP-2 da lista é
registrado. Não exige o prontuário. Existe em todos os ambientes e não tem
simulado. Desligar esconde as telas e as sugestões; o que já foi gravado fica.
A tela **Vigilância** do trilho mantém a lista nacional de doenças e agravos de
notificação compulsória (Portaria GM/MS 11.211/2026): cada publicação é uma
versão nova, com portaria e vigência, pedida com o código do autenticador, e
vale para todas as cidades do ambiente a partir da vigência. As doenças locais
são da cidade (dashboard). Nenhum dado de cidadão passa por aqui. Ordem de
deploy: api → dashboard → maintenance.

**Regulação municipal (módulo 26a).** O interruptor `care_regulation`
("Regulação municipal") liga, no dashboard, o "Pedir regulação" na consulta
(especialidade ou procedimento, CID, justificativa, cor de risco e guia em
PDF), a fila regulada por cor e tempo de espera, a autorização numa oferta
com saldo, os prestadores com cota mensal, os prazos por cor, a lista do que o
enfermeiro pode pedir, o agendamento externo e o desfecho, o número do sistema
do estado e a exportação para digitar nele; no wpda, "Meus encaminhamentos",
com a situação e nunca a posição na fila. Exige `clinical_record` (só cidades
em modo `record`): sem ele, a linha diz "prontuário da atenção primária
(clinical_record) desligado". Existe em todos os ambientes e não tem simulado.
Desligar esconde as telas; os pedidos ficam. O Rota Saúde não escreve no
SISREG, no e-SUS Regulação nem em sistema do estado. Nenhum dado de cidadão
passa por aqui. Ordem de deploy: api → dashboard e wpda → maintenance; contra
um api sem o 26a, a chave só não aparece.

**Farmácia e almoxarifado (módulo 27a).** O interruptor `pharmacy`
("Farmácia e almoxarifado") liga, no dashboard, o almoxarifado central e a
farmácia de cada unidade que dispensa: locais e equipe por local, entradas
por nota ou doação com lote, validade e conversão da embalagem, inventário de
abertura, transferência com recebimento conferido lote a lote, ajustes e
perdas (com o código do autenticador e, acima do limite da cidade, aprovação
de outra pessoa), posição por local e lote, extrato, alertas de validade e de
estoque mínimo e a dispensação pela receita digital ou externa, com o
controlado só pelo farmacêutico e a retenção da receita. Não tem
pré-requisito: liga em qualquer modo de prontuário. Existe em todos os
ambientes e não tem simulado. Desligar esconde as telas; movimentos, lotes e
dispensações ficam. Nada vai ao BNAFAR nesta entrega (27b). Nenhum dado de
cidadão passa por aqui. Ordem de deploy: api → dashboard → maintenance;
contra um api sem o 27a, a chave só não aparece.

**Saúde bucal (módulo 28).** O interruptor `dental_care` ("Saúde bucal")
liga, no dashboard, a consulta odontológica (um tipo da consulta do 19a) com
o odontograma por dente e face, o plano de tratamento, os registros de
especialidade do CEO (periograma, registro periodontal, endodontia), os
pedidos de prótese ao laboratório, a unidade CEO com tipo e especialidades,
as metas do CEO, os indicadores B1/B2 por equipe de saúde bucal e a ficha FAO
pelo exportador LEDI do módulo 16. Exige `clinical_record` (só cidades em modo
`record`): sem ele, a linha diz "prontuário da atenção primária
(clinical_record) desligado". Existe em todos os ambientes e não tem simulado.
Desligar esconde as telas; consultas, odontogramas, planos e próteses ficam
(a exclusão LGPD retém tudo, como o prontuário). Nenhum dado de cidadão passa
por aqui. Ordem de deploy: api → dashboard → maintenance; contra um api sem o
28, a chave só não aparece.

**Sala de vacina (módulo 29).** Três interruptores na mesma lista:
`vaccination` ("Sala de vacina"), `rnds_immunization` ("Envio das vacinas à RNDS
(Ministério da Saúde)") e `rnds_mock` ("RNDS simulada (desenvolvimento)").
`vaccination` só em cidade `record` (cidade `integrated` vacina no PEC, que já
envia à RNDS). `rnds_immunization` exige a credencial `rnds`, gravada pelo
administrador municipal no dashboard (certificado A1; nunca passa por aqui).
`rnds_mock` só existe fora de produção, vale para os dois envios (vacinas e, desde o módulo 26c, regulação), exige um deles ligado e tem aviso na aba. Desligar não apaga
doses, cadernetas nem estoque (a exclusão LGPD retém a dose). Ordem de deploy:
api → dashboard → wpda → maintenance; contra um api sem o 29, as chaves só não
aparecem.

**Transporte sanitário e TFD (módulo 30).** Dois interruptores na mesma lista:
`sanitary_transport` ("Transporte sanitário") e `tfd` ("Tratamento Fora de
Domicílio (TFD)"). `sanitary_transport` liga no dashboard a central de
transporte (frota, motoristas, destinos, viagens, séries, lista de passageiros)
e a tela do motorista, sem pré-requisito. `tfd` liga o laudo, a comissão, os
trechos, a ajuda de custo, o pagamento registrado, a prestação de contas e a
produção no BPA, e exige `sanitary_transport` e `clinical_record` (só cidades em
modo `record`). A aba nunca liga um pelo outro nem desliga o TFD junto com o
transporte: desligar o transporte deixa o TFD "ligada, falta pré-requisito".
Papéis, destinos e o CNES do TFD são configurados no dashboard. Existem em todos
os ambientes e não têm simulado. Desligar esconde as telas; viagens, processos e
pagamentos ficam (a exclusão LGPD retém o TFD). Nenhum dado de cidadão passa por
aqui. Ordem de deploy: api → dashboard → wpda → maintenance; contra um api sem o
30, as chaves só não aparecem.

**Atenção psicossocial (módulo 31).** O interruptor `psychosocial_care`
("Atenção psicossocial (CAPS)") liga no dashboard o CAPS: matrícula, PTS, ações,
grupos, acolhimento noturno, matriciamento, RAAS do mês e o vínculo na tela da
UBS. Exige `clinical_record`, então só vale em cidades em modo `record`. Desligar
o prontuário deixa o CAPS como "ligada, falta pré-requisito", e a aba não desliga
um pelo outro. Papéis, modalidade, equipe e leitos são configurados no dashboard;
existe em todos os ambientes, sem simulado. Desligar esconde as telas, mas
matrículas, PTS, ações e RAAS ficam (a exclusão LGPD retém o prontuário do CAPS).
Nada do CAPS chega ao cidadão nem passa por aqui. Ordem de deploy: api →
dashboard → maintenance; contra um api sem o 31, a chave só não aparece.

**Urgência e painel da TV (módulo 32a).** O interruptor `urgency_care`
("Urgência e emergência (UPA)") liga no dashboard a recepção, a classificação de
risco por cor, a fila, o atendimento médico, o desfecho e o painel do gestor nas
unidades `upa`. Exige `clinical_record`, então só vale em cidades em modo
`record`. Desligar o prontuário deixa a urgência como "ligada, falta
pré-requisito", e a aba não desliga uma pela outra. O interruptor
`waiting_room_display` ("Painel de chamada na TV da sala de espera") é
independente e vale para UPA e UBS: senha na chegada, local na chamada e a TV
pareada pelo dashboard. Protocolo de urgência, prefixo da senha, locais de
chamada e TVs são configurados no dashboard; as duas chaves existem em todos os
ambientes, sem simulado. Desligar esconde as telas, mas encontros,
classificações, desfechos, chamadas e TVs ficam (a exclusão LGPD retém o
encontro com classificação ou consulta). Ordem de deploy: api → dashboard →
maintenance; contra um api sem o 32a, as chaves só não aparecem.

**Baixa de estoque na medicação da UPA (módulo 32b).** O interruptor
`urgency_stock_deduction` ("Baixa de estoque na medicação da UPA") faz cada
medicação checada pela enfermagem na UPA dar baixa no estoque `unit` da UPA,
pelo razão da farmácia (lote por FEFO); sem saldo, a checagem é gravada e nasce
uma falta para a farmácia conciliar, e o estoque nunca fica negativo. Exige
`urgency_care` e `pharmacy` ligados e utilizáveis; com um deles desligado, a
baixa fica "ligada, falta pré-requisito", e a aba não desliga uma pela outra.
Com o prontuário desligado, a falta mostrada é a da urgência. Desligada,
observação, prescrição e checagem funcionam igual, só sem lote e sem movimento
de estoque. Leitos, prescrição e a tela de faltas da UPA ficam no dashboard; a
chave existe em todos os ambientes, sem simulado. Desligar não desfaz nada: as
administrações, os movimentos já gravados e as faltas ficam, e as faltas antigas
seguem visíveis para a farmácia. Ordem de deploy: api → dashboard → maintenance;
contra um api sem o 32b, a chave só não aparece.

**Ouvidoria do SUS (módulo 33).** O interruptor `ombudsman` ("Ouvidoria do SUS")
liga no dashboard a caixa da ouvidoria, o registro pela equipe, o
encaminhamento a setores e unidades, os prazos, o painel e o relatório anual, e
no wpda a manifestação identificada ou com identidade preservada e "Minhas
manifestações". Não tem pré-requisito: vale em qualquer modo de prontuário. O
interruptor `ombudsman_anonymous_web` ("Denúncia anônima sem login (canal do
cidadão)") liga o formulário público sem login do wpda; exige `ombudsman`.
Desligar a ouvidoria deixa a denúncia como "ligada, falta pré-requisito", e a
aba não desliga uma pela outra. Desligar só a denúncia anônima tira o formulário
público sem mexer no resto da ouvidoria. Setores, respondentes, assuntos, prazos
e o teto diário da denúncia anônima são configurados no dashboard; as duas
chaves existem em todos os ambientes, sem simulado, e as duas chegam ao
cidadão. Desligar esconde as telas, mas manifestações, encaminhamentos, anexos e
a trilha de acesso à identidade ficam (a manifestação é retida por obrigação
legal, ADR 0026). Ordem de deploy: api → dashboard → wpda → maintenance; contra
um api sem o 33, as chaves só não aparecem.

**Vigilância ambiental de endemias (módulo 35a).** O interruptor
`vector_control` ("Vigilância ambiental (endemias)") liga, no dashboard, o grupo
"Endemias" (quarteirões e risco do imóvel, ciclos e cadência, ovitrampas, LIRAa,
bloqueio de transmissão, amostras, tarefas, produtos e parâmetros, relatórios), o
boletim do agente de endemias (CBO 515140) na visita do 24b, e o boletim, a
ovitrampa, o LIRAa e o bloqueio no app de campo. Exige `home_visits` ligada e
utilizável; sem ela, ou com ela ligada sem o cadastro territorial, a linha diz
"visita domiciliar e territorial (home_visits) desligada ou incompleta", e a aba
não liga nem desliga uma pela outra. Existe em todos os ambientes, sem simulado,
e nunca chega ao cidadão. Desligar esconde as telas e recusa boletim,
ovitrampa, LIRAa e bloqueio novos (inclusive os que chegam do app); o que foi
gravado fica, e o bloqueio automático a partir da notificação para. Os papéis
"Coordenação de vigilância ambiental" e "Laboratório de entomologia", a unidade "Vigilância
ambiental e zoonoses", o local de estoque e os produtos são da cidade, no
dashboard; nenhum dado de cidadão nem endereço de caso passa por aqui. Ordem de
deploy: api → dashboard → maintenance; contra um api sem o 35a, a chave só não
aparece.

**Centro de zoonoses (módulo 35b).** O interruptor `zoonoses` ("Centro de
zoonoses") liga, no dashboard, o grupo "Zoonoses" (animais, campanhas e
vacinação antirrábica, demandas, observação do animal agressor, leishmaniose,
canil e gatil, relatórios e parâmetros), no wpda a pergunta de zoonoses na
ouvidoria, e no app de campo animal, vacinação, coleta de leishmaniose e
coleira. Exige `territory_registry` ligado e utilizável; sem ele, ou com ele
ligado e incompleto, a linha diz "cadastro individual e domiciliar
(territory_registry) desligado ou incompleto". Não depende de `vector_control`
e não o liga nem desliga; a aba não liga nem desliga uma chave pela outra.
Existe em todos os ambientes, sem simulado. Desligar esconde as telas e recusa
registros novos, inclusive os que chegam do app; o que foi gravado fica. Ligar
ou desligar chega aos aparelhos como `reset: true`. Gate de go-live: nenhum
aparelho com app anterior ao 35a numa cidade com `zoonoses` ligado (contrato
§11). A "Equipe de zoonoses", o médico veterinário (perfil profissional CBO
223305 com CRMV), a unidade "Vigilância ambiental e zoonoses", a vacina e a
coleira são da cidade, no dashboard; nenhum dado de animal, tutor, microchip ou
endereço passa por aqui. Ordem de deploy: contracts → api → dashboard, wpda e
maintenance → campo; contra um api sem o 35b, a chave só não aparece.

**Envio à BNAFAR (módulo 27b).** Cinco interruptores na aba
**Funcionalidades**. `bnafar` ("Envio à BNAFAR") exige o código IBGE da cidade
e a credencial BNAFAR do ambiente em uso; sem ela, a linha diz "credencial
BNAFAR não cadastrada para o ambiente em uso (o administrador da cidade grava
no dashboard)", e uma credencial recusada no último teste diz "credencial
BNAFAR recusada no último teste". Os três tipos exigem `bnafar` ligado e o
interruptor do domínio: `bnafar_medications` ("BNAFAR: medicamentos"),
`bnafar_vaccines` ("BNAFAR: vacinas") e `bnafar_vector_supplies` ("BNAFAR:
endemias e zoonoses", que pede `vector_control` ou `zoonoses`); com `bnafar`
desligado a linha diz "envio à BNAFAR (bnafar) desligado". `bnafar_mock`
("BNAFAR simulado") exige `bnafar` e só existe fora de produção; ligado, a aba
avisa que as remessas vão à BNAFAR simulada e não chegam ao Ministério da
Saúde. Desligar um interruptor não apaga o que já foi enviado; ligar um tipo
vale a partir do dia seguinte. A credencial é da cidade e é gravada no
dashboard pelo `municipal_admin`: nada dela passa por aqui. A aba **BNAFAR**
do detalhe da cidade mostra a situação do envio (ambiente, "Envio desde",
"Última remessa concluída", tipos ligados e a faixa de remessas atrasadas,
registros recusados e perdidos). O ambiente só se troca quando o api diz que
ele é editável, ou seja, fora de produção: ir para homologação pede só uma
confirmação; voltar para produção pede o código TOTP do momento. Depois da
troca a aba Funcionalidades é relida, porque a credencial conferida depende do
ambiente. No **Catálogo de medicamentos**, "Importar OBM" carrega o arquivo
oficial do OBM (.csv, até 5 MB) com o código TOTP; uma recusa lista até 20
linhas recusadas (linha, coluna e código), sem o conteúdo da célula, e as
apresentações sem item no catálogo vão para uma lista de revisão, que o botão
"mostrar as apresentações sem correspondência" abre. Em produção a carga do OBM
é a rake do operador (Q12). O saldo inicial do estoque é importado pela cidade,
no dashboard ("Saldo inicial", Q11), e não aqui. Ordem de deploy: api, depois
dashboard e maintenance; contra um api sem o 27b, a aba BNAFAR diz "o api
ainda não tem o envio à BNAFAR: suba o api do módulo 27b antes do
maintenance" e a seção do OBM diz "o api ainda não tem a carga do OBM: suba o
api do módulo 27b antes do maintenance". Em produção, os interruptores
dependem do maintenance existir em produção, uma pendência da plataforma (Q18).

**Envio da regulação à RNDS (módulo 26c).** Um interruptor na aba
**Funcionalidades**: `rnds_regulation` ("Envio da regulação à RNDS"). Exige
`care_regulation`, o código IBGE e a UF da cidade, e a credencial
`rnds_regulation`; sem elas, a linha diz "regulação municipal
(care_regulation) desligada ou incompleta", "credencial RNDS da regulação não
cadastrada (o administrador da cidade grava no dashboard)" ou, se recusada no
último teste, "credencial RNDS da regulação recusada no último teste". A
credencial é da cidade e é gravada no dashboard pelo `municipal_admin`
(certificado, identificador do solicitante e CNS do responsável): nada dela
passa por aqui. Ao ligar, a carga inicial manda os pedidos abertos e os
encerrados nos últimos 30 dias, no ritmo de 60 por minuto. Desligar não apaga
nada do que foi enviado: as linhas continuam calculadas, mas nada sai. O
`rnds_mock` manda ao simulado os envios ligados, só fora de produção, e o aviso
da aba diz quais (vacinas, regulação, os dois ou nenhum); sem nenhum envio
ligado, a linha dele diz "ligue antes um dos envios à RNDS (vacina ou
regulação)". Desligar `rnds_regulation` não desliga o `rnds_mock`. Ordem de
deploy: api, depois dashboard e maintenance; contra um api sem o 26c, a chave
só não aparece.

**Mapas de campo (módulo 24c).** A tela **Mapas de campo**, no trilho, é da
plataforma: o app de campo trabalha offline com um arquivo de mapa por
município, recortado de uma base do Brasil (Protomaps, dados do OpenStreetMap).
Ela mostra a base (data e idade) e, para cada cidade do catálogo, a situação do
mapa ("sem mapa", "gerando…", "pronto", "falhou"), a versão (a data da base),
o tamanho, quando foi gerado e o motivo da falha. **Gerar de novo** enfileira o
`FieldMaps::BuildJob`: recorte da base pela caixa do município mais 2 km, com
zoom até 15; o arquivo antigo só sai depois de o novo ficar pronto, então quem
está em campo não fica sem mapa. **Atualizar base** enfileira o
`FieldMaps::RefreshBaseJob`, que copia a build mais recente (download grande,
no servidor; uma cópia por vez). Os dois rodam em segundo plano e a tela não se
atualiza sozinha: use "atualizar". **Gere o mapa da cidade antes de cadastrar
aparelhos** (runbook do 24c). Base com mais de 90 dias mostra o aviso: atualize
antes de gerar. Sem base, "Gerar de novo" fica desabilitado. O arquivo não tem
dado de pessoa, e a tela não abre banco de cidade nem baixa o mapa. Os dois
pedidos ficam na Auditoria (`maintenance.field_map.build_requested` e
`maintenance.field_map.base_refresh_requested`). Ordem de deploy: api →
maintenance; contra um api sem o 24c, só esta tela mostra o aviso.

**Documentos clínicos (módulo 19c).** O interruptor `clinical_documents`
("Documentos clínicos (atestado, declaração, receita, requisição)") aparece na
mesma lista e liga como os outros; ele precisa do `clinical_record` ligado e
utilizável. O catálogo de medicamentos que a receita usa é da plataforma e fica
na tela **Medicamentos**. Ordem de deploy: api → dashboard → maintenance;
contra um api sem o 19c, só a tela Medicamentos mostra o aviso.

**Insumos na farmácia (módulo 27).** Dois interruptores na aba
**Funcionalidades**. `pharmacy_supplies` ("Insumos na farmácia") exige
`pharmacy`; sem ele, a linha diz "farmácia e almoxarifado (pharmacy)
desligada" e, em `supply_programs`, "insumos na farmácia (pharmacy_supplies)
desligados". `supply_programs` ("Programas de insumos (diabetes e estomia)")
exige `pharmacy_supplies` e `clinical_record`; sem o prontuário, a linha diz
"prontuário da atenção primária (clinical_record) desligado". A aba não liga
nem desliga um pelo outro: desligar `pharmacy_supplies` deixa
`supply_programs` como "ligada, falta pré-requisito". Os dois existem em todos os ambientes, sem simulado. A bolsa de
estomia no faturamento exige também `procedure_billing`, o que é conferido na
entrega e não no interruptor. Na tela **Medicamentos**, o painel "Catálogo de
materiais" tem o botão "Importar catálogo de materiais", com uma confirmação e
sem código TOTP: traz do CATMAT (Compras.gov) as classes 6515 e 6550, diz o que
entrou, mudou e saiu, e dá a cada material um grupo pela regra do PDM, que fica
no YAML do api (a frase mostra a contagem de todos os grupos, inclusive os
zerados). A revisão é só leitura: lista os materiais de "outro material" e os
com a unidade a conferir, e a correção é na regra do api, que vale depois do
deploy ou do reinício do api. Uma importação por vez entre as da tela. Em
produção a carga é pela rake `supplies:import_catmat`, do operador, e não
por aqui. A importação fica na Auditoria como
`maintenance.supply_catalog.imported`, só com ids e contagens. Cotas,
inscrições nos programas, comodato e o ponto de estomia são da cidade, no
dashboard, e nenhum desses dados passa por aqui. Ordem de deploy: api, depois
dashboard e maintenance; contra um api sem o 27, o painel de materiais diz
"esta API ainda não tem o catálogo de materiais — o api do módulo 27 precisa
subir antes do maintenance". O teste do catálogo público que proíbe
"insumo|material" muda no fechamento do módulo, no `apps/catalog`, e não
aqui.

**Regulação por laudo (módulo 26b).** Um interruptor na aba
**Funcionalidades**: `care_regulation_apac` ("Regulação por laudo (APAC, OCI e
AIH)"). Exige `care_regulation` ligada e a SIGTAP com o financiamento
carregado; sem a regulação, a linha diz "regulação municipal (care_regulation)
desligada ou incompleta" (Q14), e sem a carga a linha diz "SIGTAP da
competência incompleta — falta o financiamento (o operador carrega a tabela
completa do DATASUS no api)" (Q13 e Q14). Sem a carga completa da SIGTAP
(financiamento, valores SH e SP, compatibilidades), a chave fica "ligada, falta
pré-requisito", e quem carrega a tabela é o api, não esta tela. As faixas de
numeração, o momento da autorização, a FPO e os arquivos (a remessa APAC e a
fila nominal da OCI) são da cidade, no dashboard, e nenhum desses dados passa
por aqui. A aba não liga nem desliga um interruptor pelo outro. Desligar não
apaga autorização, número nem reserva: o pedido por laudo só deixa de ser
aceito. Ordem de deploy: api, depois dashboard e maintenance; contra um api sem
o 26b, a chave só não aparece.

> **Ordem de deploy:** o `api` sobe **antes** do maintenance. Contra um api
> sem os campos do módulo 16, a validação recusa a consulta da aba
> Funcionalidades, e só ela mostra o aviso; o topo e as outras abas seguem.

## Subir em dev

O app roda como o serviço `maintenance` no `docker-compose.yml` da raiz do
monorepo (ao lado de `admin`, `dashboard` e `wpda`):

```bash
docker compose up -d api maintenance
docker compose exec api bin/rails db:seed
```

Abre em **http://maintenance.localhost:5177**. Em desenvolvimento, o Vite
propaga `/graphql`, `/session`, `/invitations/enroll` e `/invitations/accept`
para o `api` (porta 3030) e troca o `Host` para `maintenance-api.localhost`,
que é o único rótulo de host que a rota de manutenção do Rails reconhece. Os
comentários de `vite.config.ts` explicam por que o `Host` é trocado e por que o
`Origin` só é injetado quando a requisição chega sem ele (GET same-origin não
manda `Origin` no navegador).

Abrir em `http://localhost:5177` **não funciona**. O navegador manda esse
`Origin`, o api compara com `MAINTENANCE_FRONTEND_ORIGIN` e recusa tudo com
403, e a tela de login mostra só a mensagem genérica, sem pista do motivo. Use
o host `maintenance.localhost`.

### Credencial de desenvolvimento

`bin/rails db:seed` no `api` semeia o mantenedor **dev@local / dev-password**,
com TOTP de segredo fixo, e imprime o `otpauth://` para escanear no
autenticador (`lib/dev_maintainer.rb`). É conta de outra tabela, diferente da
do operador do console de plataforma: o e-mail e a senha são os mesmos, mas o
segredo de TOTP é próprio. O segredo fixo sobrevive a resets do banco, e a
semente também destrava a conta bloqueada por senha errada.

### As duas variáveis de ambiente que o api precisa

O app só funciona se o `api` estiver com:

```
MAINTENANCE_API_ENABLED=true
MAINTENANCE_FRONTEND_ORIGIN=http://maintenance.localhost:5177
```

Essas duas linhas já estão como default no `docker-compose.yml` da raiz (fora
do git). Se você mudar qualquer uma delas, **recrie o container do api**
(`docker compose up -d --force-recreate api`), porque variável nova no compose
não chega a um container já rodando. Confira com:

```bash
docker exec api-dev printenv | grep MAINTENANCE
```

## Convidar um mantenedor

O caminho de verdade para criar mantenedor é o convite; a semente existe só
para não depender dele em dev. O mantenedor define a própria senha e o TOTP na
matrícula. Rode na raiz do monorepo:

```bash
docker compose exec api bin/rails "maintainer:invite[maintainer@rota-saude.com]"
```

O comando imprime `[maintainer:invite] <MAINTENANCE_FRONTEND_ORIGIN>/invitations#<token>`.
Abra esse link no navegador para completar o cadastro: escaneie o QR no app
autenticador, defina a senha (mínimo de 12 caracteres) e informe o código.
Abra o link numa aba só, porque cada abertura gera um segredo TOTP novo. Rodar
o comando de novo para uma conta já matriculada zera senha, TOTP e sessões (é o
caminho de recuperação).

## Schema e codegen

```bash
npm run schema:pull   # com o stack de dev de pé; o script sobe até a raiz sozinho
npm run codegen
```

O endpoint GraphQL exige credencial até para introspecção, então o
`schema:pull` extrai o SDL direto do api (`Maintenance::Schema.to_definition`)
para `schema.graphql`. A CI roda `codegen:check`: se o schema mudar e os tipos
gerados em `src/gql/` não forem regenerados, ela falha.

## Testes

```bash
npm run typecheck
npm test
npm run codegen:check
npm run build
```

A CI (`.github/workflows/ci.yml`) roda os quatro em todo push para `main` e em
todo PR.

### E2E

Pré-requisitos: o stack de dev de pé
(`docker compose up -d api worker maintenance`) e, uma vez só por máquina, os
binários do Chromium do Playwright:

```bash
npx playwright install chromium
```

Depois disso:

```bash
npm run e2e
```

A suíte roda no host (Playwright), contra o stack de dev, e não no container.
Não há `webServer` no `playwright.config.ts`, porque quem sobe o app é o
`docker-compose.yml`.

Cada código TOTP só é aceito uma vez (`last_otp_step`). Login, matrícula e a
criação de um token dentro do mesmo passo de 30 s seriam recusados, então a
suíte espera o próximo passo entre usos. Na prática isso leva de meio minuto a
um minuto, mas é o comportamento real que o usuário vai ter.

A suíte cria o próprio mantenedor (`rake maintainer:invite`, com e-mail único
por execução) e um token de serviço, e revoga o token ao final. Mesmo assim,
**cada execução deixa no banco de dev**:

- um mantenedor e linhas de auditoria imutáveis. É o custo aceito: a auditoria
  recusa `DELETE` por trigger, então não tente apagá-los;
- **um protocolo `e2e-…` em curitiba, aposentado ao final** (rascunho → em
  revisão → aposentado, pelo teste "protocolos"), junto com os eventos de
  domínio que cada transição emite (`protocol.draft_saved`,
  `protocol.submitted_for_review`, `protocol.retired`) e as linhas de
  auditoria da plataforma correspondentes.

O `playwright.config.ts` roda com trace, screenshot e vídeo **desligados** de
propósito. A suíte mostra dois segredos reais na tela (a chave TOTP da
matrícula e o segredo do token de serviço), e um trace ou uma captura de tela
guardados em `test-results/` os gravariam em claro. Para depurar uma falha,
rode local com `npx playwright test --headed` ou `--debug`, nunca a partir de
um artefato salvo em disco.

## Staging

```
VITE_MAINTENANCE_ENV=staging
VITE_MAINTENANCE_API_URL=https://<host-da-api-de-manutenção>
```

Em staging a origem é diferente da API (CORS, não proxy), então o navegador
manda `Origin` normalmente, sem troca de host. Uma faixa de ambiente
(`EnvBanner`) fica sempre no topo: com alcance total sobre as cidades, confundir
staging com dev é o erro mais caro que a tela pode induzir.

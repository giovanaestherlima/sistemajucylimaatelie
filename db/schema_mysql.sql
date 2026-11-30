-- ============================================================================
-- ESQUEMA COMPLETO MYSQL / MARIADB — JUCY LIMA ATELIÊ
-- Compatível com MySQL 8.0+ e MariaDB 10.6+ (Laragon e HostGator cPanel)
-- Regra de Ouro: Valores monetários sempre em CENTAVOS (INT / BIGINT)
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(150) NOT NULL,
  username VARCHAR(80) NULL UNIQUE,
  email VARCHAR(150) NULL UNIQUE,
  senha_hash TEXT NULL,
  papel VARCHAR(20) NOT NULL,
  costureira TINYINT(1) NOT NULL DEFAULT 0,
  funcionario TINYINT(1) NOT NULL DEFAULT 0,
  cargo VARCHAR(100) NULL,
  telefone VARCHAR(40) NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissoes_papeis (
  papel VARCHAR(20) PRIMARY KEY,
  modulos JSON NOT NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auditoria_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT NULL,
  entidade VARCHAR(60) NOT NULL,
  entidade_id INT NOT NULL,
  acao VARCHAR(40) NOT NULL,
  dados_anteriores JSON NULL,
  dados_novos JSON NULL,
  ip VARCHAR(60) NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_auditoria_entidade (entidade, entidade_id),
  CONSTRAINT fk_auditoria_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clientes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(180) NOT NULL,
  telefone_whatsapp VARCHAR(40) NOT NULL,
  cpf_cnpj VARCHAR(25) NULL,
  email VARCHAR(150) NULL,
  data_nascimento DATE NULL,
  endereco_logradouro VARCHAR(200) NULL,
  endereco_numero VARCHAR(30) NULL,
  endereco_complemento VARCHAR(100) NULL,
  endereco_bairro VARCHAR(100) NULL,
  endereco_cidade VARCHAR(100) NULL,
  endereco_uf VARCHAR(2) NULL,
  endereco_cep VARCHAR(15) NULL,
  observacoes TEXT NULL,
  consentimento_lgpd TINYINT(1) NOT NULL DEFAULT 1,
  anonimizado_em DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_clientes_nome (nome),
  KEY idx_clientes_telefone (telefone_whatsapp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categorias_medidas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  unidade VARCHAR(10) NOT NULL DEFAULT 'cm',
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clientes_medidas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT NOT NULL,
  data_medicao DATE NOT NULL,
  busto_cm DECIMAL(6,2) NULL,
  cintura_cm DECIMAL(6,2) NULL,
  quadril_cm DECIMAL(6,2) NULL,
  ombro_a_ombro_cm DECIMAL(6,2) NULL,
  comprimento_braco_cm DECIMAL(6,2) NULL,
  altura_corpo_cm DECIMAL(6,2) NULL,
  comprimento_calca_cm DECIMAL(6,2) NULL,
  comprimento_vestido_cm DECIMAL(6,2) NULL,
  medidas_extras JSON NULL,
  observacoes TEXT NULL,
  registrado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_medidas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE,
  CONSTRAINT fk_medidas_usuario FOREIGN KEY (registrado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS produtos_simples (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(180) NOT NULL,
  descricao TEXT NULL,
  preco_sugerido_centavos INT NOT NULL DEFAULT 0,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS atendimentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  numero_sequencial INT NOT NULL UNIQUE,
  cliente_id INT NOT NULL,
  tipo VARCHAR(120) NOT NULL DEFAULT 'CONSERTO_AJUSTE',
  status VARCHAR(30) NOT NULL,
  data_pedido DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data_validade_orcamento DATE NULL,
  data_prova DATE NULL,
  data_entrega_prometida DATE NULL,
  data_entrega_real DATETIME NULL,
  subtotal_centavos INT NOT NULL DEFAULT 0,
  desconto_tipo VARCHAR(20) NOT NULL DEFAULT 'NENHUM',
  desconto_valor_informado INT NOT NULL DEFAULT 0,
  desconto_centavos INT NOT NULL DEFAULT 0,
  total_centavos INT NOT NULL DEFAULT 0,
  valor_sinal_sugerido_centavos INT NOT NULL DEFAULT 0,
  condicoes_pagamento_texto TEXT NULL,
  observacoes_cliente TEXT NULL,
  observacoes_internas TEXT NULL,
  token_compartilhamento VARCHAR(64) NOT NULL UNIQUE,
  aprovado_em DATETIME NULL,
  cancelado_em DATETIME NULL,
  motivo_cancelamento TEXT NULL,
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_atendimentos_cliente (cliente_id),
  KEY idx_atendimentos_status (status),
  KEY idx_atendimentos_entrega (data_entrega_prometida),
  CONSTRAINT fk_atendimentos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_atendimentos_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS atendimento_itens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  atendimento_id INT NOT NULL,
  ordem INT NOT NULL DEFAULT 1,
  tipo_peca VARCHAR(80) NOT NULL DEFAULT 'Peça',
  tipo_servico VARCHAR(60) NULL,
  descricao TEXT NOT NULL,
  quantidade INT NOT NULL DEFAULT 1,
  valor_unitario_centavos INT NOT NULL DEFAULT 0,
  valor_total_centavos INT NOT NULL DEFAULT 0,
  status_item VARCHAR(30) NOT NULL DEFAULT 'PENDENTE',
  responsavel_id INT NULL,
  foto_referencia_url LONGTEXT NULL,
  produto_simples_id INT NULL,
  codigo_servico_fiscal VARCHAR(40) NULL,
  aliquota_iss_percentual DECIMAL(5,2) NULL,
  ncm_ou_cnae VARCHAR(30) NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_atendimento_itens_atend (atendimento_id),
  CONSTRAINT fk_itens_atendimento FOREIGN KEY (atendimento_id) REFERENCES atendimentos(id) ON DELETE CASCADE,
  CONSTRAINT fk_itens_responsavel FOREIGN KEY (responsavel_id) REFERENCES usuarios(id),
  CONSTRAINT fk_itens_prod_simples FOREIGN KEY (produto_simples_id) REFERENCES produtos_simples(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS atendimento_historico (
  id INT AUTO_INCREMENT PRIMARY KEY,
  atendimento_id INT NOT NULL,
  usuario_id INT NULL,
  tipo_evento VARCHAR(40) NOT NULL,
  status_anterior VARCHAR(30) NULL,
  status_novo VARCHAR(30) NULL,
  valor_anterior_centavos INT NULL,
  valor_novo_centavos INT NULL,
  descricao_evento TEXT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_hist_atendimento FOREIGN KEY (atendimento_id) REFERENCES atendimentos(id) ON DELETE CASCADE,
  CONSTRAINT fk_hist_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contas_financeiras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(120) NOT NULL UNIQUE,
  tipo VARCHAR(30) NOT NULL,
  saldo_inicial_centavos INT NOT NULL DEFAULT 0,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categorias_financeiras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  codigo_interno VARCHAR(50) NULL UNIQUE,
  nome VARCHAR(120) NOT NULL,
  tipo VARCHAR(20) NOT NULL,
  natureza VARCHAR(20) NOT NULL,
  sistema_padrao TINYINT(1) NOT NULL DEFAULT 0,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS formas_pagamento (
  id INT AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(40) NOT NULL UNIQUE,
  nome VARCHAR(100) NOT NULL,
  tipo VARCHAR(30) NOT NULL,
  taxa_percentual DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  prazo_recebimento_dias INT NOT NULL DEFAULT 0,
  max_parcelas INT NOT NULL DEFAULT 1,
  conta_destino_padrao_id INT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_forma_conta FOREIGN KEY (conta_destino_padrao_id) REFERENCES contas_financeiras(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS credores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(160) NOT NULL,
  documento VARCHAR(40) NULL,
  telefone VARCHAR(40) NULL,
  observacoes TEXT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tipos_peca (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS produtos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(60) NOT NULL UNIQUE,
  tipo_peca_id INT NULL,
  tipo_peca_nome VARCHAR(80) NOT NULL,
  descricao TEXT NOT NULL,
  tamanho VARCHAR(30) NOT NULL DEFAULT 'Único',
  cor VARCHAR(60) NOT NULL DEFAULT '',
  tecido VARCHAR(100) NULL,
  marca VARCHAR(100) NULL,
  preco_venda_centavos INT NOT NULL,
  preco_custo_centavos INT NULL,
  quantidade_atual INT NOT NULL DEFAULT 1,
  estoque_minimo INT NOT NULL DEFAULT 1,
  localizacao VARCHAR(100) NULL,
  observacoes TEXT NULL,
  status VARCHAR(25) NOT NULL DEFAULT 'DISPONIVEL',
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_produtos_status (status),
  KEY idx_produtos_tipo (tipo_peca_nome),
  CONSTRAINT fk_produtos_tipo FOREIGN KEY (tipo_peca_id) REFERENCES tipos_peca(id),
  CONSTRAINT fk_produtos_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS produto_fotos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  produto_id INT NOT NULL,
  url TEXT NOT NULL,
  thumb_url TEXT NOT NULL,
  ordem INT NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_produto_fotos_prod (produto_id),
  CONSTRAINT fk_fotos_produto FOREIGN KEY (produto_id) REFERENCES produtos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reservas_produto (
  id INT AUTO_INCREMENT PRIMARY KEY,
  produto_id INT NOT NULL,
  cliente_id INT NOT NULL,
  observacoes TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ATIVA',
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  encerrado_em DATETIME NULL,
  KEY idx_reservas_prod_status (produto_id, status),
  CONSTRAINT fk_reserva_produto FOREIGN KEY (produto_id) REFERENCES produtos(id) ON DELETE CASCADE,
  CONSTRAINT fk_reserva_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_reserva_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendas_produtos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  numero_venda INT NOT NULL UNIQUE,
  atendimento_id INT NULL,
  cliente_id INT NULL,
  cliente_avulso_nome VARCHAR(120) NULL,
  subtotal_centavos INT NOT NULL DEFAULT 0,
  desconto_centavos INT NOT NULL DEFAULT 0,
  total_centavos INT NOT NULL DEFAULT 0,
  valor_pago_centavos INT NOT NULL DEFAULT 0,
  data_venda DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data_vencimento DATE NOT NULL,
  status VARCHAR(25) NOT NULL DEFAULT 'ABERTA',
  observacoes TEXT NULL,
  vendedor_id INT NULL,
  chave_idempotencia VARCHAR(100) NULL UNIQUE,
  cancelado_em DATETIME NULL,
  motivo_cancelamento TEXT NULL,
  cancelado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_vendas_cliente (cliente_id),
  KEY idx_vendas_status (status),
  KEY idx_vendas_data (data_venda),
  CONSTRAINT fk_vendas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_vendas_vendedor FOREIGN KEY (vendedor_id) REFERENCES usuarios(id),
  CONSTRAINT fk_vendas_cancelado FOREIGN KEY (cancelado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS venda_itens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  venda_id INT NOT NULL,
  produto_id INT NULL,
  origem_item VARCHAR(20) NOT NULL,
  codigo_snapshot VARCHAR(60) NULL,
  tipo_peca_nome VARCHAR(80) NOT NULL,
  descricao TEXT NOT NULL,
  tamanho VARCHAR(30) NOT NULL DEFAULT 'Único',
  quantidade INT NOT NULL DEFAULT 1,
  preco_unitario_centavos INT NOT NULL,
  subtotal_centavos INT NOT NULL,
  ordem INT NOT NULL DEFAULT 1,
  KEY idx_venda_itens_venda (venda_id),
  KEY idx_venda_itens_prod (produto_id),
  CONSTRAINT fk_vi_venda FOREIGN KEY (venda_id) REFERENCES vendas_produtos(id) ON DELETE CASCADE,
  CONSTRAINT fk_vi_produto FOREIGN KEY (produto_id) REFERENCES produtos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS estoque_movimentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  produto_id INT NOT NULL,
  tipo VARCHAR(30) NOT NULL,
  quantidade_delta INT NOT NULL,
  saldo_anterior INT NOT NULL,
  saldo_posterior INT NOT NULL,
  motivo TEXT NULL,
  venda_id INT NULL,
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_est_mov_prod (produto_id),
  CONSTRAINT fk_em_produto FOREIGN KEY (produto_id) REFERENCES produtos(id),
  CONSTRAINT fk_em_venda FOREIGN KEY (venda_id) REFERENCES vendas_produtos(id),
  CONSTRAINT fk_em_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lancamentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  natureza VARCHAR(20) NOT NULL,
  origem VARCHAR(30) NOT NULL,
  atendimento_id INT NULL,
  venda_produto_id INT NULL,
  categoria_id INT NOT NULL,
  beneficiario_id INT NULL,
  credor_id INT NULL,
  descricao TEXT NOT NULL,
  valor_total_centavos INT NOT NULL,
  valor_ja_pago_centavos INT NOT NULL DEFAULT 0,
  data_competencia DATE NOT NULL,
  data_vencimento DATE NOT NULL,
  data_baixa DATE NULL,
  status VARCHAR(25) NOT NULL,
  recorrente TINYINT(1) NOT NULL DEFAULT 0,
  recorrencia_grupo_id VARCHAR(64) NULL,
  parcela_atual INT NULL DEFAULT 1,
  total_parcelas INT NULL DEFAULT 1,
  comprovante_url LONGTEXT NULL,
  comprovante_nome VARCHAR(255) NULL,
  cancelado_em DATETIME NULL,
  motivo_cancelamento TEXT NULL,
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_lanc_atendimento (atendimento_id),
  KEY idx_lanc_venda_prod (venda_produto_id),
  KEY idx_lanc_vencimento (data_vencimento),
  KEY idx_lanc_status (status),
  CONSTRAINT fk_lanc_atendimento FOREIGN KEY (atendimento_id) REFERENCES atendimentos(id),
  CONSTRAINT fk_lanc_venda_prod FOREIGN KEY (venda_produto_id) REFERENCES vendas_produtos(id),
  CONSTRAINT fk_lanc_categoria FOREIGN KEY (categoria_id) REFERENCES categorias_financeiras(id),
  CONSTRAINT fk_lanc_beneficiario FOREIGN KEY (beneficiario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_lanc_credor FOREIGN KEY (credor_id) REFERENCES credores(id),
  CONSTRAINT fk_lanc_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS caixas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conta_financeira_id INT NOT NULL,
  data_referencia DATE NOT NULL,
  status VARCHAR(20) NOT NULL,
  saldo_abertura_centavos INT NOT NULL DEFAULT 0,
  saldo_esperado_fechamento_centavos INT NULL,
  saldo_contado_fechamento_centavos INT NULL,
  diferenca_fechamento_centavos INT NULL,
  observacoes TEXT NULL,
  aberto_por_id INT NULL,
  fechado_por_id INT NULL,
  aberto_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fechado_em DATETIME NULL,
  CONSTRAINT fk_caixas_conta FOREIGN KEY (conta_financeira_id) REFERENCES contas_financeiras(id),
  CONSTRAINT fk_caixas_aberto FOREIGN KEY (aberto_por_id) REFERENCES usuarios(id),
  CONSTRAINT fk_caixas_fechado FOREIGN KEY (fechado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pagamentos_recebidos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  numero_recibo INT NOT NULL UNIQUE,
  atendimento_id INT NULL,
  venda_produto_id INT NULL,
  tipo_parcela VARCHAR(25) NOT NULL,
  grupo_pagamento_misto_id VARCHAR(64) NULL,
  forma_pagamento_id INT NOT NULL,
  conta_financeira_id INT NOT NULL,
  parcelas_cartao INT NOT NULL DEFAULT 1,
  valor_bruto_centavos INT NOT NULL,
  taxa_centavos INT NOT NULL DEFAULT 0,
  valor_liquido_centavos INT NOT NULL,
  data_pagamento DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data_baixa DATE NOT NULL,
  data_prevista_credito DATE NOT NULL,
  observacoes TEXT NULL,
  comprovante_url LONGTEXT NULL,
  comprovante_nome VARCHAR(255) NULL,
  chave_idempotencia VARCHAR(100) NULL UNIQUE,
  estornado TINYINT(1) NOT NULL DEFAULT 0,
  estornado_em DATETIME NULL,
  motivo_estorno TEXT NULL,
  recebido_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_pg_atendimento (atendimento_id),
  KEY idx_pg_venda_prod (venda_produto_id),
  CONSTRAINT fk_pg_atendimento FOREIGN KEY (atendimento_id) REFERENCES atendimentos(id),
  CONSTRAINT fk_pg_venda_prod FOREIGN KEY (venda_produto_id) REFERENCES vendas_produtos(id),
  CONSTRAINT fk_pg_forma FOREIGN KEY (forma_pagamento_id) REFERENCES formas_pagamento(id),
  CONSTRAINT fk_pg_conta FOREIGN KEY (conta_financeira_id) REFERENCES contas_financeiras(id),
  CONSTRAINT fk_pg_usuario FOREIGN KEY (recebido_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lancamento_baixas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  lancamento_id INT NOT NULL,
  pagamento_recebido_id INT NULL,
  conta_financeira_id INT NOT NULL,
  forma_pagamento_id INT NOT NULL,
  beneficiario_id INT NULL,
  credor_id INT NULL,
  valor_bruto_centavos INT NOT NULL,
  taxa_centavos INT NOT NULL DEFAULT 0,
  valor_liquido_centavos INT NOT NULL,
  data_baixa DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  comprovante_url LONGTEXT NULL,
  comprovante_nome VARCHAR(255) NULL,
  chave_idempotencia VARCHAR(100) NULL UNIQUE,
  estornado TINYINT(1) NOT NULL DEFAULT 0,
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_lb_lancamento FOREIGN KEY (lancamento_id) REFERENCES lancamentos(id),
  CONSTRAINT fk_lb_pgto FOREIGN KEY (pagamento_recebido_id) REFERENCES pagamentos_recebidos(id),
  CONSTRAINT fk_lb_conta FOREIGN KEY (conta_financeira_id) REFERENCES contas_financeiras(id),
  CONSTRAINT fk_lb_forma FOREIGN KEY (forma_pagamento_id) REFERENCES formas_pagamento(id),
  CONSTRAINT fk_lb_beneficiario FOREIGN KEY (beneficiario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_lb_credor FOREIGN KEY (credor_id) REFERENCES credores(id),
  CONSTRAINT fk_lb_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS caixa_movimentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  caixa_id INT NULL,
  conta_financeira_id INT NOT NULL,
  tipo VARCHAR(30) NOT NULL,
  origem VARCHAR(35) NOT NULL,
  valor_centavos INT NOT NULL,
  descricao TEXT NOT NULL,
  pagamento_recebido_id INT NULL,
  lancamento_baixa_id INT NULL,
  movimento_estornado_id INT NULL,
  data_baixa DATE NOT NULL,
  criado_por_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cm_conta (conta_financeira_id),
  KEY idx_cm_data (criado_em),
  CONSTRAINT fk_cm_caixa FOREIGN KEY (caixa_id) REFERENCES caixas(id),
  CONSTRAINT fk_cm_conta FOREIGN KEY (conta_financeira_id) REFERENCES contas_financeiras(id),
  CONSTRAINT fk_cm_pgto FOREIGN KEY (pagamento_recebido_id) REFERENCES pagamentos_recebidos(id),
  CONSTRAINT fk_cm_baixa FOREIGN KEY (lancamento_baixa_id) REFERENCES lancamento_baixas(id),
  CONSTRAINT fk_cm_estornado FOREIGN KEY (movimento_estornado_id) REFERENCES caixa_movimentos(id),
  CONSTRAINT fk_cm_usuario FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fechamentos_periodo (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ano_mes VARCHAR(7) NOT NULL UNIQUE,
  fechado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fechado_por_id INT NULL,
  observacoes TEXT NULL,
  CONSTRAINT fk_fech_usuario FOREIGN KEY (fechado_por_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS config_fiscal (
  id INT PRIMARY KEY,
  fiscal_habilitado TINYINT(1) NOT NULL DEFAULT 0,
  razao_social VARCHAR(200) DEFAULT 'Jucy Lima Ateliê',
  nome_fantasia VARCHAR(200) DEFAULT 'Jucy Lima Ateliê',
  cnpj VARCHAR(25) DEFAULT '',
  inscricao_municipal VARCHAR(40) DEFAULT '',
  inscricao_estadual VARCHAR(40) DEFAULT '',
  regime_tributario VARCHAR(30) NOT NULL DEFAULT 'MEI',
  endereco_logradouro VARCHAR(200) DEFAULT '',
  endereco_numero VARCHAR(30) DEFAULT '',
  endereco_complemento VARCHAR(100) DEFAULT '',
  endereco_bairro VARCHAR(100) DEFAULT '',
  endereco_codigo_ibge_municipio VARCHAR(20) DEFAULT '',
  endereco_municipio VARCHAR(100) DEFAULT '',
  endereco_uf VARCHAR(2) DEFAULT '',
  endereco_cep VARCHAR(15) DEFAULT '',
  telefone_emitente VARCHAR(40) DEFAULT '(86) 99909-2294',
  instagram_emitente VARCHAR(80) DEFAULT '@jucylima_atelie',
  email_emitente VARCHAR(150) DEFAULT '',
  codigo_servico_padrao VARCHAR(40) DEFAULT '14.09',
  descricao_servico_padrao VARCHAR(200) DEFAULT 'Alfaiataria e costura sob medida / consertos de vestuário',
  aliquota_iss_padrao DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  ambiente VARCHAR(20) NOT NULL DEFAULT 'HOMOLOGACAO',
  provedor_ativo VARCHAR(30) NOT NULL DEFAULT 'FAKE_TESTE',
  credenciais_criptografadas TEXT NULL,
  atualizado_por_id INT NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notas_fiscais (
  id INT AUTO_INCREMENT PRIMARY KEY,
  atendimento_id INT NOT NULL,
  pagamento_recebido_id INT NULL,
  tipo VARCHAR(15) NOT NULL DEFAULT 'NFSE',
  status VARCHAR(25) NOT NULL DEFAULT 'NAO_EMITIDA',
  numero VARCHAR(50) NULL,
  serie VARCHAR(20) NULL,
  codigo_verificacao_ou_chave VARCHAR(100) NULL,
  valor_total_centavos INT NOT NULL,
  data_emissao DATETIME NULL,
  pdf_url TEXT NULL,
  xml_url TEXT NULL,
  provedor_utilizado VARCHAR(40) NULL,
  mensagem_erro TEXT NULL,
  resposta_bruta_json JSON NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_nf_atendimento FOREIGN KEY (atendimento_id) REFERENCES atendimentos(id),
  CONSTRAINT fk_nf_pgto FOREIGN KEY (pagamento_recebido_id) REFERENCES pagamentos_recebidos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

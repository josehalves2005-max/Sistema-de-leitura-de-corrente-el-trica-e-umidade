const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORTA = 5000;

const LIMITE_ENERGIA = 5.0; // Amperes (A)
const LIMITE_AGUA = 70.0;   // Umidade / Fluxo (%)
const MAX_REGISTROS = 300;  // Retenção máxima no SQLite real

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Memória isolada para o Modo Simulação (não suja o banco real)
let estadoSimulacao = {
  energiaAtual: 3.1,
  aguaAtual: 42.0,
  historicoEnergia: [],
  historicoAgua: []
};

// Conexão com o banco SQLite (Dados Reais)
const db = new sqlite3.Database('./meu_big_data.db', (erro) => {
  if (erro) {
    console.error('[ERRO BANCO] Falha ao conectar no SQLite:', erro.message);
  } else {
    console.log('[BANCO] Conectado ao arquivo meu_big_data.db (Dados Reais)');
    garantirEstruturaBanco();
  }
});

function garantirEstruturaBanco() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS consumo_energia (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      valor_leitura REAL,
      horario TEXT
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS consumo_agua (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      valor_leitura REAL,
      horario TEXT
    )`);
  });
}

function gerarCarimboTempo() {
  const agora = new Date();
  const dia = String(agora.getDate()).padStart(2, '0');
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const hora = String(agora.getHours()).padStart(2, '0');
  const min = String(agora.getMinutes()).padStart(2, '0');
  const seg = String(agora.getSeconds()).padStart(2, '0');
  return `${dia}/${mes} ${hora}:${min}:${seg}`;
}

function registrarLeituraReal(tabela, valor) {
  return new Promise((resolve, reject) => {
    const horario = gerarCarimboTempo();
    db.run(
      `INSERT INTO ${tabela} (valor_leitura, horario) VALUES (?, ?)`,
      [valor, horario],
      function (erro) {
        if (erro) return reject(erro);
        db.run(
          `DELETE FROM ${tabela} WHERE id NOT IN (
            SELECT id FROM ${tabela} ORDER BY id DESC LIMIT ?
          )`,
          [MAX_REGISTROS]
        );
        resolve(this.lastID);
      }
    );
  });
}

// Rota 1: Recebe dados reais do Wokwi (aceita /, /receber_dados ou qualquer rota POST)
app.post(['/', '/receber_dados', '/dados', '/sensor', '/api/dados'], async (req, res) => {
  try {
    const payload = req.body;
    const corrente = parseFloat(payload.corrente ?? payload.energia ?? payload.valor_energia);
    const umidade = parseFloat(payload.umidade ?? payload.agua ?? payload.valor_agua);

    if (!isNaN(corrente)) await registrarLeituraReal('consumo_energia', corrente);
    if (!isNaN(umidade)) await registrarLeituraReal('consumo_agua', umidade);

    console.log(`[WOKWI REAL] Energia: ${corrente} A | Água/Umidade: ${umidade} %`);
    res.status(200).json({ status: 'ok', mensagem: 'Leitura real salva' });
  } catch (erro) {
    res.status(500).json({ status: 'erro', detalhes: erro.message });
  }
});

// Rota 2: Entrega os dois blocos separados ('real' e 'simulacao')
app.get('/api/dados', (req, res) => {
  db.all(`SELECT valor_leitura, horario FROM consumo_energia ORDER BY id DESC LIMIT 15`, [], (errE, listaE) => {
    if (errE) return res.status(500).json({ erro: errE.message });

    db.all(`SELECT valor_leitura, horario FROM consumo_agua ORDER BY id DESC LIMIT 15`, [], (errA, listaA) => {
      if (errA) return res.status(500).json({ erro: errA.message });

      const realEnergia = listaE.length > 0 ? listaE[0].valor_leitura : 0;
      const realAgua = listaA.length > 0 ? listaA[0].valor_leitura : 0;

      res.json({
        limites: { energia: LIMITE_ENERGIA, agua: LIMITE_AGUA },
        real: {
          energia: realEnergia,
          agua: realAgua,
          alertaEnergia: realEnergia > LIMITE_ENERGIA,
          alertaAgua: realAgua > LIMITE_AGUA,
          historicoEnergia: listaE.reverse(),
          historicoAgua: listaA.reverse()
        },
        simulacao: {
          energia: estadoSimulacao.energiaAtual,
          agua: estadoSimulacao.aguaAtual,
          alertaEnergia: estadoSimulacao.energiaAtual > LIMITE_ENERGIA,
          alertaAgua: estadoSimulacao.aguaAtual > LIMITE_AGUA,
          historicoEnergia: estadoSimulacao.historicoEnergia,
          historicoAgua: estadoSimulacao.historicoAgua
        }
      });
    });
  });
});

// Rota 3: Controla o Modo Simulação (anomalia, resetar, projeção semana/mês)
app.post('/api/simular', (req, res) => {
  const { tipo } = req.body;
  const carimbo = gerarCarimboTempo();

  if (tipo === 'anomalia') {
    const picoCorrente = Number((LIMITE_ENERGIA + 2.6 + Math.random() * 1.9).toFixed(2));
    const vazamentoAgua = Number((LIMITE_AGUA + 14.0 + Math.random() * 13.0).toFixed(2));

    estadoSimulacao.energiaAtual = picoCorrente;
    estadoSimulacao.aguaAtual = vazamentoAgua;
    estadoSimulacao.historicoEnergia.push({ valor_leitura: picoCorrente, horario: carimbo });
    estadoSimulacao.historicoAgua.push({ valor_leitura: vazamentoAgua, horario: carimbo });

    if (estadoSimulacao.historicoEnergia.length > 15) estadoSimulacao.historicoEnergia.shift();
    if (estadoSimulacao.historicoAgua.length > 15) estadoSimulacao.historicoAgua.shift();

    return res.json({
      mensagem: 'Anomalia gerada no Modo Simulação (seu banco real não foi alterado).',
      energiaSimulada: picoCorrente,
      aguaSimulada: vazamentoAgua
    });
  }

  if (tipo === 'resetar') {
    const normalE = Number((2.2 + Math.random() * 1.5).toFixed(2));
    const normalA = Number((35.0 + Math.random() * 15.0).toFixed(2));

    estadoSimulacao.energiaAtual = normalE;
    estadoSimulacao.aguaAtual = normalA;
    estadoSimulacao.historicoEnergia.push({ valor_leitura: normalE, horario: carimbo });
    estadoSimulacao.historicoAgua.push({ valor_leitura: normalA, horario: carimbo });

    return res.json({ mensagem: 'Simulação normalizada para valores padrão.' });
  }

  const dias = tipo === 'mes' ? 30 : 7;
  const descricaoPeriodo = tipo === 'mes' ? '1 Mês (30 dias)' : '1 Semana (7 dias)';

  db.get(`SELECT AVG(valor_leitura) as media FROM consumo_energia`, [], (err1, rowE) => {
    db.get(`SELECT AVG(valor_leitura) as media FROM consumo_agua`, [], (err2, rowA) => {
      const mediaE = rowE?.media || 3.0;
      const mediaA = rowA?.media || 45.0;

      const kwhProjetado = Number(((mediaE * 127 * 24 * dias) / 1000).toFixed(2));
      const custoEstimado = Number((kwhProjetado * 0.85).toFixed(2));
      const ocupacaoLimiteEnergia = Number(((mediaE / LIMITE_ENERGIA) * 100).toFixed(1));
      const ocupacaoLimiteAgua = Number(((mediaA / LIMITE_AGUA) * 100).toFixed(1));

      res.json({
        periodo: descricaoPeriodo,
        mediaCorrente: Number(mediaE.toFixed(2)),
        mediaAgua: Number(mediaA.toFixed(2)),
        kwhProjetado,
        custoEstimado,
        ocupacaoLimiteEnergia,
        ocupacaoLimiteAgua,
        classificacaoRisco:
          mediaE > LIMITE_ENERGIA || mediaA > LIMITE_AGUA
            ? 'CRÍTICO (Média real acima do padrão)'
            : 'CONTROLADO (Dentro da faixa esperada)'
      });
    });
  });
});

// Rota 4: Gera relatório estatístico dos dados reais
app.get('/api/relatorio', (req, res) => {
  const consultaEnergia = `
    SELECT COUNT(*) as total, AVG(valor_leitura) as media, MAX(valor_leitura) as pico,
    SUM(CASE WHEN valor_leitura > ${LIMITE_ENERGIA} THEN 1 ELSE 0 END) as excedentes
    FROM consumo_energia`;

  const consultaAgua = `
    SELECT COUNT(*) as total, AVG(valor_leitura) as media, MAX(valor_leitura) as pico,
    SUM(CASE WHEN valor_leitura > ${LIMITE_AGUA} THEN 1 ELSE 0 END) as excedentes
    FROM consumo_agua`;

  db.get(consultaEnergia, [], (err1, dadosE) => {
    db.get(consultaAgua, [], (err2, dadosA) => {
      res.json({
        geradoEm: gerarCarimboTempo(),
        limites: { energia: LIMITE_ENERGIA, agua: LIMITE_AGUA },
        energia: {
          totalLeituras: dadosE?.total || 0,
          media: Number((dadosE?.media || 0).toFixed(2)),
          picoMaximo: Number((dadosE?.pico || 0).toFixed(2)),
          anomaliasDetectadas: dadosE?.excedentes || 0
        },
        agua: {
          totalLeituras: dadosA?.total || 0,
          media: Number((dadosA?.media || 0).toFixed(2)),
          picoMaximo: Number((dadosA?.pico || 0).toFixed(2)),
          anomaliasDetectadas: dadosA?.excedentes || 0
        }
      });
    });
  });
});

// Inicialização escutando em 0.0.0.0 para compatibilidade total com Dev Tunnels
app.listen(PORTA, '0.0.0.0', () => {
  console.log(`[SERVIDOR] Ativo em http://localhost:${PORTA}`);
});
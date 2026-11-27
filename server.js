const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORTA = 5000;

const LIMITE_ENERGIA = 5.0;
const LIMITE_AGUA = 70.0;
const MAX_REGISTROS = 300;
const TENSAO_REDE = 127;
const TARIFA_KWH = 0.85;
const TARIFA_M3_AGUA = 7.50;

app.use(cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'] }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database(path.join(__dirname, 'meu_big_data.db'), (erro) => {
  if (erro) {
    console.error('[ERRO BANCO]', erro.message);
  } else {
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
    db.run(`DELETE FROM consumo_energia`);
    db.run(`DELETE FROM consumo_agua`);
    console.log('[SISTEMA] Banco SQLite inicializado e limpo para nova sessao.');
  });
}

function gerarCarimboTempo() {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}

let estadoSimulacao = {
  energiaAtual: 2.4,
  aguaAtual: 35.0,
  historicoEnergia: [],
  historicoAgua: []
};

function alimentarHistoricoSimulacao(energia, agua) {
  const horario = gerarCarimboTempo();
  estadoSimulacao.energiaAtual = energia;
  estadoSimulacao.aguaAtual = agua;
  estadoSimulacao.historicoEnergia.push({ valor_leitura: energia, horario });
  estadoSimulacao.historicoAgua.push({ valor_leitura: agua, horario });
  if (estadoSimulacao.historicoEnergia.length > 15) estadoSimulacao.historicoEnergia.shift();
  if (estadoSimulacao.historicoAgua.length > 15) estadoSimulacao.historicoAgua.shift();
}

alimentarHistoricoSimulacao(2.4, 35.0);

app.post('/receber_dados', (req, res) => {
  const corrente = parseFloat(req.body.corrente);
  const umidade = parseFloat(req.body.umidade);

  if (isNaN(corrente) || isNaN(umidade)) {
    return res.status(400).json({ erro: 'Valores invalidos enviados pelo sensor.' });
  }

  const horario = gerarCarimboTempo();

  db.serialize(() => {
    db.run(`INSERT INTO consumo_energia (valor_leitura, horario) VALUES (?, ?)`, [corrente, horario]);
    db.run(`INSERT INTO consumo_agua (valor_leitura, horario) VALUES (?, ?)`, [umidade, horario]);
    db.run(`DELETE FROM consumo_energia WHERE id NOT IN (SELECT id FROM consumo_energia ORDER BY id DESC LIMIT ?)`, [MAX_REGISTROS]);
    db.run(`DELETE FROM consumo_agua WHERE id NOT IN (SELECT id FROM consumo_agua ORDER BY id DESC LIMIT ?)`, [MAX_REGISTROS]);
  });

  res.status(200).json({ status: 'ok', corrente, umidade, horario });
});

app.get('/api/dados', (req, res) => {
  db.all(`SELECT valor_leitura, horario FROM consumo_energia ORDER BY id DESC LIMIT 15`, (errE, rowsE) => {
    if (errE) return res.status(500).json({ erro: errE.message });

    db.all(`SELECT valor_leitura, horario FROM consumo_agua ORDER BY id DESC LIMIT 15`, (errA, rowsA) => {
      if (errA) return res.status(500).json({ erro: errA.message });

      const histE = rowsE.reverse();
      const histA = rowsA.reverse();
      const ultE = histE.length ? histE[histE.length - 1].valor_leitura : 0;
      const ultA = histA.length ? histA[histA.length - 1].valor_leitura : 0;

      res.json({
        real: {
          energia: ultE,
          agua: ultA,
          alertaEnergia: ultE > LIMITE_ENERGIA,
          alertaAgua: ultA > LIMITE_AGUA,
          historicoEnergia: histE,
          historicoAgua: histA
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

app.post('/api/simular', (req, res) => {
  const { tipo, origem } = req.body;

  if (tipo === 'anomalia') {
    const picoEnergia = Number((6.2 + Math.random() * 2.5).toFixed(2));
    const picoAgua = Number((78.0 + Math.random() * 18.0).toFixed(2));
    alimentarHistoricoSimulacao(picoEnergia, picoAgua);
    return res.json({ status: 'anomalia_gerada', energia: picoEnergia, agua: picoAgua });
  }

  if (tipo === 'resetar') {
    alimentarHistoricoSimulacao(2.3, 32.0);
    return res.json({ status: 'normalizado' });
  }

  const dias = tipo === 'mes' ? 30 : 7;
  const periodoTexto = tipo === 'mes' ? '30 Dias' : '7 Dias';

  const calcularEEnviar = (correnteBase, aguaBase, nomeOrigem) => {
    const potenciaKw = (correnteBase * TENSAO_REDE) / 1000;
    const kwhProjetado = potenciaKw * 24 * dias;
    const custoEnergia = kwhProjetado * TARIFA_KWH;

    const litrosHora = (aguaBase / 100) * 120;
    const litrosEstimados = litrosHora * 24 * dias;
    const metrosCubicos = litrosEstimados / 1000;
    const custoAgua = metrosCubicos * TARIFA_M3_AGUA;

    const custoTotal = custoEnergia + custoAgua;
    const risco = (correnteBase > LIMITE_ENERGIA || aguaBase > LIMITE_AGUA)
      ? 'CRITICO — Consumo acima dos limites operacionais'
      : 'NORMAL — Operacao dentro da faixa segura';

    res.json({
      periodo: periodoTexto,
      origem: nomeOrigem,
      classificacaoRisco: risco,
      correnteBase: correnteBase.toFixed(2),
      kwhProjetado: kwhProjetado.toFixed(2),
      custoEnergia: custoEnergia.toFixed(2),
      aguaBase: aguaBase.toFixed(2),
      litrosEstimados: litrosEstimados.toFixed(0),
      metrosCubicos: metrosCubicos.toFixed(2),
      custoAgua: custoAgua.toFixed(2),
      custoTotalCombinado: custoTotal.toFixed(2)
    });
  };

  if (origem === 'simulacao') {
    return calcularEEnviar(estadoSimulacao.energiaAtual, estadoSimulacao.aguaAtual, 'Ambiente de Simulacao');
  }

  db.get(`SELECT valor_leitura FROM consumo_energia ORDER BY id DESC LIMIT 1`, (e1, rE) => {
    db.get(`SELECT valor_leitura FROM consumo_agua ORDER BY id DESC LIMIT 1`, (e2, rA) => {
      const cBase = rE ? rE.valor_leitura : 0;
      const aBase = rA ? rA.valor_leitura : 0;
      calcularEEnviar(cBase, aBase, 'Leitura Real (Sensor)');
    });
  });
});

app.get('/api/relatorio', (req, res) => {
  db.all(`SELECT valor_leitura FROM consumo_energia`, (e1, rowsE) => {
    db.all(`SELECT valor_leitura FROM consumo_agua`, (e2, rowsA) => {
      const resumir = (lista, limite) => {
        if (!lista || !lista.length) return { totalLeituras: 0, media: '0.00', picoMaximo: '0.00', anomaliasDetectadas: 0 };
        const vals = lista.map((x) => x.valor_leitura);
        const soma = vals.reduce((a, b) => a + b, 0);
        return {
          totalLeituras: vals.length,
          media: (soma / vals.length).toFixed(2),
          picoMaximo: Math.max(...vals).toFixed(2),
          anomaliasDetectadas: vals.filter((v) => v > limite).length
        };
      };

      res.json({
        geradoEm: new Date().toLocaleString('pt-BR'),
        limites: { energia: LIMITE_ENERGIA, agua: LIMITE_AGUA },
        energia: resumir(rowsE, LIMITE_ENERGIA),
        agua: resumir(rowsA, LIMITE_AGUA)
      });
    });
  });
});

app.post('/api/limpar', (req, res) => {
  db.serialize(() => {
    db.run(`DELETE FROM consumo_energia`);
    db.run(`DELETE FROM consumo_agua`);
  });
  estadoSimulacao.historicoEnergia = [];
  estadoSimulacao.historicoAgua = [];
  alimentarHistoricoSimulacao(2.4, 35.0);
  res.json({ status: 'limpo' });
});

app.listen(PORTA, '0.0.0.0', () => {
  console.log(`Servidor SDAEH ativo em http://localhost:${PORTA}`);
});
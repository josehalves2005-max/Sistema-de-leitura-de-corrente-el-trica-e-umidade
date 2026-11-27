let graficoGaugeEnergia, graficoGaugeAgua, graficoLinhaHistorico;
let modoAtual = 'real';
let cacheDadosAPI = null;
let autoRefreshAtivo = true;
let intervaloRefresh = null;

document.addEventListener('DOMContentLoaded', () => {
  construirGraficos();
  sincronizarDados();
  iniciarCicloRefresh();
});

function iniciarCicloRefresh() {
  if (intervaloRefresh) clearInterval(intervaloRefresh);
  if (autoRefreshAtivo) {
    intervaloRefresh = setInterval(sincronizarDados, 2000);
  }
}

async function forcarAtualizacao() {
  await sincronizarDados();
}

function alternarAutoRefresh() {
  autoRefreshAtivo = !autoRefreshAtivo;
  const botao = document.getElementById('btn-auto-refresh');

  if (autoRefreshAtivo) {
    botao.textContent = 'Auto-Refresh: Ativo (2s)';
    botao.className = 'btn btn-normal';
    sincronizarDados();
    iniciarCicloRefresh();
  } else {
    botao.textContent = 'Auto-Refresh: Pausado';
    botao.className = 'btn btn-secundario';
    clearInterval(intervaloRefresh);
  }
}

function selecionarModo(novoModo, botaoClicado) {
  document.querySelectorAll('.aba-btn').forEach((btn) => btn.classList.remove('ativa'));
  if (botaoClicado) botaoClicado.classList.add('ativa');

  const secMonitoramento = document.getElementById('aba-monitoramento');
  const secAjuda = document.getElementById('aba-ajuda');

  if (novoModo === 'ajuda') {
    secMonitoramento.classList.remove('ativa');
    secAjuda.classList.add('ativa');
    return;
  }

  secAjuda.classList.remove('ativa');
  secMonitoramento.classList.add('ativa');
  modoAtual = novoModo;

  document.getElementById('resultado-projecao').classList.add('oculto');

  const banner = document.getElementById('banner-fonte');
  const controlesReal = document.getElementById('controles-real');
  const controlesSim = document.getElementById('controles-simulacao');
  const tituloHist = document.getElementById('titulo-historico');

  if (modoAtual === 'real') {
    banner.textContent = 'FONTE ATIVA: LEITURAS REAIS DO SENSOR (WOKWI / SQLITE)';
    banner.className = 'banner-fonte banner-real';
    controlesReal.classList.remove('oculto');
    controlesSim.classList.add('oculto');
    tituloHist.textContent = 'Historico Temporal — Leitura Real (Sensor)';
  } else {
    banner.textContent = 'FONTE ATIVA: MODO SIMULACAO (DADOS ISOLADOS EM MEMORIA)';
    banner.className = 'banner-fonte banner-simulacao';
    controlesReal.classList.add('oculto');
    controlesSim.classList.remove('oculto');
    tituloHist.textContent = 'Historico Temporal — Ambiente de Simulacao';
  }

  if (cacheDadosAPI) renderizarPainel(cacheDadosAPI);
}

function construirGraficos() {
  const opcoesGauge = {
    responsive: true,
    maintainAspectRatio: false,
    rotation: -90,
    circumference: 180,
    cutout: '75%',
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
    animation: { duration: 250 }
  };

  graficoGaugeEnergia = new Chart(document.getElementById('gaugeEnergia'), {
    type: 'doughnut',
    data: { datasets: [{ data: [0, 10], backgroundColor: ['#1d4ed8', '#e2e8f0'], borderWidth: 0 }] },
    options: opcoesGauge
  });

  graficoGaugeAgua = new Chart(document.getElementById('gaugeAgua'), {
    type: 'doughnut',
    data: { datasets: [{ data: [0, 100], backgroundColor: ['#15803d', '#e2e8f0'], borderWidth: 0 }] },
    options: opcoesGauge
  });

  graficoLinhaHistorico = new Chart(document.getElementById('graficoHistorico'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'Energia / Corrente (A)',
          data: [],
          borderColor: '#b91c1c',
          backgroundColor: 'rgba(185, 28, 28, 0.1)',
          tension: 0.3,
          fill: true
        },
        {
          label: 'Agua / Umidade (%)',
          data: [],
          borderColor: '#15803d',
          backgroundColor: 'rgba(21, 128, 61, 0.1)',
          tension: 0.3,
          fill: false
        }
      ]
    },
    options: { responsive: true, scales: { y: { beginAtZero: true } } }
  });
}

async function sincronizarDados() {
  try {
    const resposta = await fetch('/api/dados');
    cacheDadosAPI = await resposta.json();
    renderizarPainel(cacheDadosAPI);
  } catch (erro) {
    console.error('[ERRO SINCRONIZACAO]', erro);
  }
}

function renderizarPainel(dados) {
  const fonte = modoAtual === 'real' ? dados.real : dados.simulacao;

  const corrente = Number(fonte.energia || 0);
  const umidade = Number(fonte.agua || 0);

  document.getElementById('valor-energia').textContent = `${corrente.toFixed(2)} A`;
  document.getElementById('valor-agua').textContent = `${umidade.toFixed(2)} %`;

  const tetoGaugeEnergia = Math.max(10, corrente * 1.2);
  const corEnergia = fonte.alertaEnergia ? '#b91c1c' : '#1d4ed8';
  graficoGaugeEnergia.data.datasets[0].data = [corrente, Math.max(tetoGaugeEnergia - corrente, 0)];
  graficoGaugeEnergia.data.datasets[0].backgroundColor[0] = corEnergia;
  graficoGaugeEnergia.update();

  document.getElementById('card-energia').classList.toggle('em-alerta', fonte.alertaEnergia);
  document.getElementById('alerta-energia').classList.toggle('oculto', !fonte.alertaEnergia);

  const corAgua = fonte.alertaAgua ? '#b91c1c' : '#15803d';
  graficoGaugeAgua.data.datasets[0].data = [Math.min(umidade, 100), Math.max(100 - umidade, 0)];
  graficoGaugeAgua.data.datasets[0].backgroundColor[0] = corAgua;
  graficoGaugeAgua.update();

  document.getElementById('card-agua').classList.toggle('em-alerta', fonte.alertaAgua);
  document.getElementById('alerta-agua').classList.toggle('oculto', !fonte.alertaAgua);

  graficoLinhaHistorico.data.labels = fonte.historicoEnergia.map((r) => r.horario);
  graficoLinhaHistorico.data.datasets[0].data = fonte.historicoEnergia.map((r) => r.valor_leitura);
  graficoLinhaHistorico.data.datasets[1].data = fonte.historicoAgua.map((r) => r.valor_leitura);
  graficoLinhaHistorico.update();
}

async function dispararSimulacaoAnomalia() {
  await fetch('/api/simular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: 'anomalia' })
  });
  await sincronizarDados();
}

async function normalizarSimulacao() {
  await fetch('/api/simular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: 'resetar' })
  });
  await sincronizarDados();
}

async function calcularProjecao(tipo) {
  const resp = await fetch('/api/simular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo, origem: modoAtual })
  });
  const p = await resp.json();

  const painel = document.getElementById('resultado-projecao');
  painel.classList.remove('oculto');
  painel.innerHTML = `
    <h3>Projecao Financeira Combinada (${p.periodo}) — ${p.origem}</h3>
    <p><strong>Diagnostico Operacional:</strong> ${p.classificacaoRisco}</p>
    <div class="grid-metricas-projecao">
      <div class="metrica-box">
        <span>Gasto de Energia</span>
        <strong>R$ ${p.custoEnergia}</strong>
        <span>${p.kwhProjetado} kWh (${p.correnteBase} A)</span>
      </div>
      <div class="metrica-box">
        <span>Gasto de Agua</span>
        <strong>R$ ${p.custoAgua}</strong>
        <span>${p.litrosEstimados} L / ${p.metrosCubicos} m3 (${p.aguaBase}%)</span>
      </div>
      <div class="metrica-box metrica-total">
        <span>Custo Total Combinado</span>
        <strong>R$ ${p.custoTotalCombinado}</strong>
        <span>Energia + Agua no periodo</span>
      </div>
    </div>
  `;
}

async function exportarRelatorio() {
  const resp = await fetch('/api/relatorio');
  const r = await resp.json();

  const conteudo = [
    `RELATORIO OFICIAL DE MONITORAMENTO IOT (DADOS REAIS) - ${r.geradoEm}`,
    `==================================================================`,
    `ENERGIA ELETRICA (Limite: ${r.limites.energia} A)`,
    `- Total de leituras reais analisadas: ${r.energia.totalLeituras}`,
    `- Media real registrada: ${r.energia.media} A`,
    `- Pico maximo real: ${r.energia.picoMaximo} A`,
    `- Ocorrencias acima do limite: ${r.energia.anomaliasDetectadas}`,
    ``,
    `AGUA / UMIDADE (Limite: ${r.limites.agua} %)`,
    `- Total de leituras reais analisadas: ${r.agua.totalLeituras}`,
    `- Media real registrada: ${r.agua.media} %`,
    `- Pico maximo real: ${r.agua.picoMaximo} %`,
    `- Ocorrencias acima do limite: ${r.agua.anomaliasDetectadas}`
  ].join('\n');

  const box = document.getElementById('box-relatorio');
  box.classList.remove('oculto');
  box.innerHTML = `<pre style="white-space: pre-wrap; font-size: 0.9rem; color: #0f172a;">${conteudo}</pre>`;

  const arquivo = new Blob([conteudo], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(arquivo);
  link.download = `relatorio_iot_real_${Date.now()}.txt`;
  link.click();
}
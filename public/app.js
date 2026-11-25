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
    intervaloRefresh = setInterval(sincronizarDados, 2000); // Atualiza a cada 2 segundos
  }
}

// Botão: Força atualização imediata ao clicar
async function forcarAtualizacao() {
  await sincronizarDados();
}

// Botão: Liga ou desliga o refresh automático constante
function alternarAutoRefresh() {
  autoRefreshAtivo = !autoRefreshAtivo;
  const botao = document.getElementById('btn-auto-refresh');

  if (autoRefreshAtivo) {
    botao.textContent = '⏱️ Auto-Refresh: LIGADO (2s)';
    botao.className = 'btn btn-normal';
    sincronizarDados();
    iniciarCicloRefresh();
  } else {
    botao.textContent = '⏸️ Auto-Refresh: PAUSADO';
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

  const banner = document.getElementById('banner-fonte');
  const controlesReal = document.getElementById('controles-real');
  const controlesSim = document.getElementById('controles-simulacao');
  const tituloHist = document.getElementById('titulo-historico');

  if (modoAtual === 'real') {
    banner.textContent = '📡 EXIBINDO LEITURAS REAIS DO SENSOR (WOKWI / BANCO DE DADOS)';
    banner.className = 'banner-fonte banner-real';
    controlesReal.classList.remove('oculto');
    controlesSim.classList.add('oculto');
    tituloHist.textContent = '📈 Histórico Recente — Leitura Real (Wokwi)';
  } else {
    banner.textContent = '🧪 MODO SIMULAÇÃO ATIVO (DADOS ISOLADOS DE TESTE)';
    banner.className = 'banner-fonte banner-simulacao';
    controlesReal.classList.add('oculto');
    controlesSim.classList.remove('oculto');
    tituloHist.textContent = '📈 Histórico Recente — Ambiente de Simulação';
  }

  if (cacheDadosAPI) renderizarPainel(cacheDadosAPI);
}

function construirGraficos() {
  const opcoesGauge = {
    rotation: -90,
    circumference: 180,
    cutout: '72%',
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
    animation: { duration: 350 }
  };

  graficoGaugeEnergia = new Chart(document.getElementById('gaugeEnergia'), {
    type: 'doughnut',
    data: { datasets: [{ data: [0, 10], backgroundColor: ['#1f77b4', '#e2e8f0'], borderWidth: 0 }] },
    options: opcoesGauge
  });

  graficoGaugeAgua = new Chart(document.getElementById('gaugeAgua'), {
    type: 'doughnut',
    data: { datasets: [{ data: [0, 100], backgroundColor: ['#2ca02c', '#e2e8f0'], borderWidth: 0 }] },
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
          borderColor: '#FF4B4B',
          backgroundColor: 'rgba(255, 75, 75, 0.15)',
          tension: 0.3,
          fill: true
        },
        {
          label: 'Água / Umidade (%)',
          data: [],
          borderColor: '#2ca02c',
          backgroundColor: 'rgba(44, 160, 44, 0.1)',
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
    console.error('[ERRO SINCRONIZAÇÃO]', erro);
  }
}

function renderizarPainel(dados) {
  const fonte = modoAtual === 'real' ? dados.real : dados.simulacao;

  const corrente = Number(fonte.energia || 0);
  const umidade = Number(fonte.agua || 0);

  document.getElementById('valor-energia').textContent = `${corrente.toFixed(2)} A`;
  document.getElementById('valor-agua').textContent = `${umidade.toFixed(2)} %`;

  const corEnergia = fonte.alertaEnergia ? '#d62728' : '#1f77b4';
  graficoGaugeEnergia.data.datasets[0].data = [Math.min(corrente, 10), Math.max(10 - corrente, 0)];
  graficoGaugeEnergia.data.datasets[0].backgroundColor[0] = corEnergia;
  graficoGaugeEnergia.update();

  document.getElementById('card-energia').classList.toggle('em-alerta', fonte.alertaEnergia);
  document.getElementById('alerta-energia').classList.toggle('oculto', !fonte.alertaEnergia);

  const corAgua = fonte.alertaAgua ? '#d62728' : '#2ca02c';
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
  const resp = await fetch('/api/simular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: 'anomalia' })
  });
  const resultado = await resp.json();
  await sincronizarDados();
  alert(`${resultado.mensagem}\nCorrente simulada: ${resultado.energiaSimulada} A | Água simulada: ${resultado.aguaSimulada} %`);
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
    body: JSON.stringify({ tipo })
  });
  const p = await resp.json();

  const painel = document.getElementById('resultado-projecao');
  painel.classList.remove('oculto');
  painel.innerHTML = `
    <h3>Projeção para ${p.periodo} (Baseada na média real do Wokwi)</h3>
    <p><strong>Classificação de Risco:</strong> ${p.classificacaoRisco}</p>
    <hr class="divisor" />
    <p>⚡ <strong>Média Real de Corrente:</strong> <code>${p.mediaCorrente} A</code> (${p.ocupacaoLimiteEnergia}% do limite operacional).</p>
    <p>💡 <strong>Consumo Acumulado Estimado:</strong> <code>${p.kwhProjetado} kWh</code> (~<strong>R$ ${p.custoEstimado}</strong> no período).</p>
    <p>💧 <strong>Média Real de Água / Umidade:</strong> <code>${p.mediaAgua}%</code> (${p.ocupacaoLimiteAgua}% do limite operacional).</p>
  `;
}

async function exportarRelatorio() {
  const resp = await fetch('/api/relatorio');
  const r = await resp.json();

  const conteudo = [
    `RELATÓRIO OFICIAL DE MONITORAMENTO IOT (DADOS REAIS) - ${r.geradoEm}`,
    `==================================================================`,
    `ENERGIA ELÉTRICA (Teto: ${r.limites.energia} A)`,
    `- Total de leituras reais analisadas: ${r.energia.totalLeituras}`,
    `- Média real registrada: ${r.energia.media} A`,
    `- Pico máximo real: ${r.energia.picoMaximo} A`,
    `- Ocorrências acima do limite: ${r.energia.anomaliasDetectadas}`,
    ``,
    `ÁGUA / UMIDADE (Teto: ${r.limites.agua} %)`,
    `- Total de leituras reais analisadas: ${r.agua.totalLeituras}`,
    `- Média real registrada: ${r.agua.media} %`,
    `- Pico máximo real: ${r.agua.picoMaximo} %`,
    `- Ocorrências acima do limite: ${r.agua.anomaliasDetectadas}`
  ].join('\n');

  const box = document.getElementById('box-relatorio');
  box.classList.remove('oculto');
  box.innerHTML = `<pre style="white-space: pre-wrap; font-size: 0.9rem;">${conteudo}</pre>`;

  const arquivo = new Blob([conteudo], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(arquivo);
  link.download = `relatorio_iot_real_${Date.now()}.txt`;
  link.click();
}
# Sistema de Monitoramento Inteligente IoT (Energia Eletrica e Fluxo Hidrico)

Plataforma Full-Stack de telemetria IoT desenvolvida em Node.js, Express, SQLite3 e Chart.js. O sistema realiza a ingestao de leituras de sensores via protocolo HTTP/JSON (integrado ao simulador Wokwi / ESP32 por meio de tunelamento HTTPS), armazena os dados reais em banco relacional embarcado com politica de retencao circular e disponibiliza um ambiente de simulacao isolado em memoria para testes de sobrecarga e projecoes financeiras combinadas.

---

## 1. Requisitos de Sistema

* **Node.js** (versao 18.0 ou superior) e gerenciador **npm**
* **Git** (controle de versao)
* **Visual Studio Code** (para encaminhamento de porta via Dev Tunnels)

---

## 2. Como Executar o Projeto (Comandos Simplificados)
Instalar dependencias do código: npm run setup
Iniciar: npm start
### Passo 1: Clonar o repositorio e acessar a pasta
```bash
git clone [https://github.com/josehalves2005-max/Sistema-de-leitura-de-corrente-el-trica-e-umidade.git](https://github.com/josehalves2005-max/Sistema-de-leitura-de-corrente-el-trica-e-umidade.git)
cd Sistema-de-leitura-de-corrente-el-trica-e-umidade

#Acessar o painel web: http://localhost:5000
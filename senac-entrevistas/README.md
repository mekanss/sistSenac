# Entrevista Pré-Matrícula · Senac Uberlândia

Sistema interno para cadastro por senha de atendimento, formulário, entrevista e acompanhamento de turmas. A tela Relatórios inclui uma planilha filtrável e download em XLSX.

## Configuração local

1. Instale Node.js 24 e disponibilize um banco PostgreSQL.
2. Copie `.env.example` para `.env` e configure `DATABASE_URL`, `ADMIN_USERNAME` e `ADMIN_PASSWORD`. Use uma senha de 14 a 128 caracteres.
3. Execute `npm ci` e `npm run setup`. A inicialização cria as tabelas e insere o administrador com senha armazenada como hash. Reexecutar o setup preserva a senha existente.
4. Execute `npm start` e acesse http://localhost:3000.

## Git e Vercel

1. Envie o conteúdo desta pasta a um repositório Git privado. O arquivo `.env` é ignorado.
2. Importe o repositório na Vercel como projeto Express, com Node.js 24. Configure `DATABASE_URL` no ambiente de produção. Para previews, use um banco de testes.
3. Inicialize o banco de produção uma vez com `npm run setup`, usando a conexão de produção e os valores do administrador no seu ambiente local. As variáveis de criação do administrador são necessárias somente nessa etapa.
4. Abra o deploy pela URL HTTPS e valide o fluxo com cadastros fictícios.

Documentação oficial sobre Express e publicação pela Vercel: https://vercel.com/docs/frameworks/backend/express

## Regras desta versão

- A mesma conta inicial tem acesso a todas as áreas. As operações de leitura e escrita exigem sessão válida no servidor.
- A senha de atendimento é única nesta instalação, de 1 a 1000. O formulário precisa estar concluído para o candidato entrar na fila de entrevistas.
- O Mapa Forms mantém os 92 itens, incluindo as observações originais dos itens 89 a 92. Os campos de coleta usam os enunciados do mapa. Onde faltavam opções oficiais para múltipla escolha, a interface aceita uma opção por linha e grava uma lista.
- Os indicadores de frequência usam os intervalos das referências. A pontuação de risco permanece pendente da definição dos critérios.
- O Excel inclui dados operacionais e identifica o candidato por senha e iniciais. Formulários e anotações ficam no sistema. Backups e restaurações são feitos pelo PostgreSQL, com as ferramentas do provedor escolhido.

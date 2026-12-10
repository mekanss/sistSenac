## Atualização dos questionários

Os anexos detalham 48 campos do Momento 1 e 46 do Momento 2. Os novos
preenchimentos usam as novas tabelas. Registros com respostas anteriores
continuam na versão original para evitar reinterpretar códigos reaproveitados.

Antes de publicar esta atualização, execute o setup com o banco já usado no
deploy. No Windows em que foi preciso usar os certificados do sistema:

```powershell
node --use-system-ca --env-file-if-exists=.env scripts/setup.js
```

O setup adiciona as colunas de perfil, acompanhamento e autoria. É idempotente e
preserva as contas e senhas existentes. Contas anteriores ficam como
administradores. Para criar outra conta, use um novo usuário e senha no arquivo
`.env`. Opcionalmente configure `ACCOUNT_ROLE=interviewer` ou
`ACCOUNT_ROLE=viewer`. Sem essa variável, a nova conta é administradora.
Os entrevistadores editam cadastro e os dois momentos da entrevista. A equipe
de consulta tem acesso de leitura. Administradores editam o acompanhamento e
podem excluir cadastros.

Após o setup, envie este código ao repositório conectado à Vercel. O deploy
continua usando a `DATABASE_URL` já cadastrada.

A análise mostra somente os três fatores com pesos explicitados nos anexos,
com os respectivos pontos e dimensões. A classificação final ainda depende
da tabela completa de pesos. Os fatores servem para acompanhamento pedagógico.
As menções usam UC 1 a UC 18 enquanto os nomes oficiais não são fornecidos.

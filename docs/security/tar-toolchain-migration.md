# Migração das ferramentas para tar 8

A atualização abrange dependências conhecidamente vulneráveis no lockfile, incluindo tar, websocket-driver, ws, minimatch e cross-spawn. A ausência de avisos na auditoria é relativa ao registro e data consultados, sem comprovar ausência de outras falhas ou a versão publicada.

Firebase Tools cria arquivos com `await tar.create({file,...}, files)`, compatível com tar 8. O node-gyp 13.1.0 extraía downloads com `pipeline(..., tar.extract())`; tar 8 retorna uma promessa e recebe `input`, de modo que apenas substituir a versão quebra esse caminho.

`patches/node-gyp@13.1.0.patch` adapta esse ponto para um iterável de bytes. O SHA-256 é calculado sobre os mesmos bytes comprimidos baixados, e a comparação com SHASUMS256.txt, o filtro de headers, o rollback e a limpeza de temporários permanecem ativos. Erros de leitura/extracão são propagados. A extração por arquivo e o fluxo separado de node.lib não foram alterados.

Os cinco testes em `scripts/tar-toolchain.test.cjs` usam arquivos fictícios e substituem a função de download antes de carregar o instalador: verificam download válido, checksum incorreto, stream interrompido, arquivo local e criação de arquivo pelo Firebase Tools. Não fazem download real de headers, não compilam código nativo nem publicam recursos. Os testes de node-gyp cobrem macOS/Linux; o caminho específico de bibliotecas Windows permanece fora desta revisão.

O patch tem versão e hash no lockfile. Ao atualizar node-gyp/re2, revisar se a correção já existe no upstream, remover a adaptação quando cabível e repetir os testes, a instalação congelada e os checks nativos. Não remover a verificação de checksum para fazer um teste passar.

A validação existente do CI continua em PRs e na main. Retirou-se apenas o disparo duplicado em pushes de branches codex que já terão PR.

Fontes: [migração de tar 8](https://github.com/isaacs/node-tar/releases/tag/v8.0.0), [API de tar 8.1.3](https://github.com/isaacs/node-tar/blob/v8.1.3/README.md).

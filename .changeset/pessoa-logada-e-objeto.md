---
'@adaflow/router-sdk': minor
---

Pessoa logada, objeto e arquivos no chat:

- `userToken` por chamada envia o login do Adaflow, para o consumo ser da pessoa e da organização dela. Vale com a chave de um Aplicativo da Adalink. Valor vazio é recusado antes do envio.
- `userTokens.create` troca o JWT de 15 minutos por um token curto, para trabalho em segundo plano.
- `chat.completions.createObject` devolve o objeto no formato do schema, com `RouterObjectError` para resposta cortada, filtrada ou ilegível.
- `pdfPart` e `imagePart` montam PDF e imagem na mensagem.

Pasta local de modelos OCR offline (Tesseract) para o Banco de Questões.

Para habilitar OCR offline em imagens (PNG/JPG/WEBP) e PDFs escaneados sem acesso à rede:
1. Coloque o arquivo de idioma em português em:
   /tessdata/por.traineddata
   (ou /tessdata/por.traineddata.gz)

PDFs com camada de texto selecionável funcionam imediatamente via pdfjs-dist local sem precisar do traineddata.

// importa os bibliotecas necessários
const serialport = require('serialport');
const express = require('express');
const mysql = require('mysql2');

// constantes para configurações
const SERIAL_BAUD_RATE = 9600;
const SERVIDOR_PORTA = 3300;

// habilita ou desabilita a inserção de dados no banco de dados
const HABILITAR_OPERACAO_INSERIR = true;
const CALIBRACAO = 0.3
const idSetores = [1, 2, 3, 4, 5]

// função para comunicação serial
const serial = async (
    listaSensorSujo,
    listaSensorControle
) => {

    // conexão com o banco de dados MySQL
    let poolBancoDados = mysql.createPool(
        {
            host: '10.18.32.88',
            user: 'cellara_dml',
            password: '#Urubu100',
            database: 'cellara',
            port: 3307
        }
    ).promise();

    // lista as portas seriais disponíveis e procura pelo Arduino
    const portas = await serialport.SerialPort.list();
    const portaArduino = portas.find((porta) => porta.vendorId == 2341 && porta.productId == 43);
    if (!portaArduino) {
        throw new Error('O arduino não foi encontrado em nenhuma porta serial');
    }

    // configura a porta serial com o baud rate especificado
    const arduino = new serialport.SerialPort(
        {
            path: portaArduino.path,
            baudRate: SERIAL_BAUD_RATE
        }
    );

    // evento quando a porta serial é aberta
    arduino.on('open', () => {
        console.log(`A leitura do arduino foi iniciada na porta ${portaArduino.path} utilizando Baud Rate de ${SERIAL_BAUD_RATE}`);
    });

    // processa os dados recebidos do Arduino
    arduino.pipe(new serialport.ReadlineParser({ delimiter: '\r\n' })).on('data', async (data) => {
        console.log(data);
        const irradiancia = parseFloat(data);

        let irradianciaControle
        if (listaSensorSujo.length < 5) {
            irradianciaControle = irradiancia
        } else {
            const i = (listaSensorSujo.length - 5) % 5;
            irradianciaControle = listaSensorSujo[i]
        }
        console.log("ANTES:" + irradianciaControle)

        irradianciaControle += 10
        console.log("DEPOIS:" + irradianciaControle)
        
        // Armazena no sensor real
        listaSensorSujo.push(irradiancia);
        listaSensorControle.push(irradianciaControle);

        let sl = ((1 - irradiancia / irradianciaControle) * 100) * CALIBRACAO
        if (irradianciaControle == 0) {
            sl = 100
        }
        if (sl < 0) {
            sl = 0
        }

        // insere os dados no banco de dados (se habilitado)
        if (HABILITAR_OPERACAO_INSERIR) {
            // este insert irá inserir os dados na tabela "captura"
            await poolBancoDados.execute(
                `INSERT INTO captura (valor, fk_setor, fk_tipo_sensor) VALUES
                    (?, ?, ?),
                    (?, ?, ?)`,
                [irradianciaControle, idSetores[0], 1,
                    irradiancia, idSetores[0], 2]
            );
            console.log("valores inseridos no banco: ", irradiancia, irradianciaControle);

            let tipo_alerta = null
            if (sl >= 10) {
                tipo_alerta = 2
            } else if (sl >= 5) {
                tipo_alerta = 1
            }

            await poolBancoDados.execute(
                `INSERT INTO soiling_loss (valor, fk_setor, fk_tipo_alerta) VALUES
                    (?, ?, ?)`,
                [sl, idSetores[0], tipo_alerta]
            );
            console.log("valores inseridos (sl) no banco: ", sl);

            for (let i = 1; i < idSetores.length; i++) {
                const setor = idSetores[i]
                const variacao = Math.random() * 2
                const slSetor = sl + variacao

                let tipo_alerta = null
                if (slSetor >= 10) {
                    tipo_alerta = 2
                } else if (slSetor >= 5) {
                    tipo_alerta = 1
                }

                await poolBancoDados.execute(
                    `INSERT INTO captura (valor, fk_setor, fk_tipo_sensor) VALUES
                    (?, ?, ?),
                    (?, ?, ?)`,
                    [irradianciaControle, setor, 1,
                        irradiancia, setor, 2]
                );

                await poolBancoDados.execute(
                    `INSERT INTO soiling_loss (valor, fk_setor, fk_tipo_alerta) VALUES
                    (?, ?, ?)`,
                    [slSetor, setor, tipo_alerta]
                );
            }
        }

    });

    // evento para lidar com erros na comunicação serial
    arduino.on('error', (mensagem) => {
        console.error(`Erro no arduino (Mensagem: ${mensagem}`)
    });
}

// função para criar e configurar o servidor web
const servidor = (
    listaSensorSujo,
    listaSensorControle
) => {
    const app = express();

    // configurações de requisição e resposta
    app.use((request, response, next) => {
        response.header('Access-Control-Allow-Origin', '*');
        response.header('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept');
        next();
    });

    // inicia o servidor na porta especificada
    app.listen(SERVIDOR_PORTA, () => {
        console.log(`API executada com sucesso na porta ${SERVIDOR_PORTA}`);
    });

    // define os endpoints da API para cada tipo de sensor
    app.get('/capturas/sujeira', (_, response) => {
        return response.json(listaSensorSujo);
    });

    app.get('/capturas/controle', (_, response) => {
        return response.json(listaSensorControle);
    });
}

// função para criar e configurar o servidor web
(async () => {
    // arrays para armazenar os valores dos sensores
    const listaSensorSujo = [];
    const listaSensorControle = [];

    // inicia a comunicação serial
    await serial(
        listaSensorSujo,
        listaSensorControle
    );

    // inicia o servidor web
    servidor(listaSensorSujo, listaSensorControle);
})();
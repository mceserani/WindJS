import ModbusRTU from 'modbus-serial';
import mysql from 'mysql2/promise';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Parametri di connessione Modbus Seriale
const modbusParams = {
    port: process.argv[2] || '/dev/ttyUSB0',
    baudRate: parseInt(process.argv[3]) || 115200,
    dataBits: 8,
    stopBits: 1,
    parity: process.argv[4] || 'none',
    unitId: parseInt(process.argv[5]) || 24,
    timeout: 5000,
    retries: 3,
    retryDelay: 1000
};

// Configurazione database MySQL/MariaDB
const dbConfig = {
    host: 'localhost',
    user: 'mceserani',
    password: '*Pippo_1979', // Inserisci la password impostata
    database: 'sensorlab',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

// Creazione del pool di connessioni
// const pool = mysql.createPool(dbConfig);

// Inizializzazione del client Modbus
const client = new ModbusRTU();

// Creazione della tabella se non esiste
async function initDatabase() {
    try {
        const connection = await pool.getConnection();
        await connection.query(`
            CREATE TABLE IF NOT EXISTS Misure (
                id INT AUTO_INCREMENT PRIMARY KEY,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                temperature INT,
                humidity INT,
                PM10 INT,
                PM25 INT,
                VOC INT,
                NOx INT,
                CO2 INT,
                light INT,
                pressure INT,
                unit_id INT
            )
        `);
        connection.release();
        console.log("Database e tabella inizializzati.");
    } catch (err) {
        console.error("Errore di connessione al database MySQL:", err);
        process.exit(1);
    }
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function readModbusRegisters(startAddress, quantity) {
    let lastError = null;
    for (let attempt = 1; attempt <= modbusParams.retries; attempt++) {
        try {
            const response = await client.readHoldingRegisters(startAddress, quantity);
            return response.data;
        } catch (error) {
            lastError = error;
            if (attempt < modbusParams.retries) await sleep(modbusParams.retryDelay);
        }
    }
    return null;
}

async function readModbusRegister(address) {
    let lastError = null;
    for (let attempt = 1; attempt <= modbusParams.retries; attempt++) {
        try {
            const response = await client.readHoldingRegisters(address, 1);
            return response.data[0];
        } catch (error) {
            lastError = error;
            if (attempt < modbusParams.retries) await sleep(modbusParams.retryDelay);
        }
    }
    return null;
}

function logToFile(message) {
    const logFilePath = join(__dirname, 'sensorModbus.log');
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] ${message}\n`;

    fs.appendFile(logFilePath, logMessage, (err) => {
        if (err) console.error('Errore durante la scrittura del log:', err);
    });
}

// Funzione asincrona per salvare i dati su MySQL
async function saveToDatabase(values, unitId) {
    try {
        const query = `
            INSERT INTO Misure (
                temperature, humidity, PM10, PM25, VOC, NOx, CO2, light, pressure, unit_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        await pool.execute(query, [
            values[0], values[1], values[2], values[3], values[4], 
            values[5], values[6], values[7], values[8], unitId
        ]);
        logToFile(`Misura salvata correttamente nel database: ${JSON.stringify(values)}`);
    } catch (err) {
        console.error('Errore durante il salvataggio nel database MySQL:', err);
        logToFile(`Errore salvataggio DB: ${err.message}`);
    }
}

async function main() {
    let isRunning = true;
    process.on('SIGINT', () => { isRunning = false; });

    // await initDatabase();

    try {
        await client.connectRTUBuffered(modbusParams.port, {
            baudRate: modbusParams.baudRate,
            dataBits: modbusParams.dataBits,
            stopBits: modbusParams.stopBits,
            parity: modbusParams.parity
        });
        
        client.setID(modbusParams.unitId);
        client.setTimeout(modbusParams.timeout);

        while (isRunning) {
            try {
                const values = new Array(2).fill(null);

                // const firstBatch = await readModbusRegisters(64, 6);
                // if (firstBatch) {
                //     for (let i = 0; i < 6; i++) values[i] = firstBatch[i];
                // }

                values[1] = await readModbusRegister(48);
                values[2] = await readModbusRegister(49);
                // values[8] = await readModbusRegister(113);

                // Aspetta che il salvataggio finisca prima di procedere
                // await saveToDatabase(values, modbusParams.unitId);

                console.log(`Wspeed = ${values[1]/10}, Wdir = ${values[2]}`);

                await sleep(100);
            } catch (error) {
                await sleep(100);
            }
        }

        client.close();
        // await pool.end();
        
    } catch (error) {
        console.log(error.message);
        client.close();
        // await pool.end();
        process.exit(1);
    }
}

main();
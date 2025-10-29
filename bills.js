import PDFDocument from "pdfkit";
import { convert } from "html-to-text";
import fs from "fs";
import { Command } from "commander";
import { count } from "console";
const program = new Command()
    .version('0.0.1')
    .description('Fetch bills from Pop and Pay')
    .requiredOption('-t, --token <type>', 'API token')
    .requiredOption('-s, --start-date <startDate>', 'Date de début eg. 2024-10-01T22:00:00Z')
    .requiredOption('-e, --end-date <endDate>', 'Date de fin eg. 2025-09-30T22:00:00Z')
    .option('-o, --out-folder <outFolder>', 'Output folder', 'out')
    .parse(process.argv);

const options = program.opts();
const outFolder = options.outFolder;
const outPdfFolder = `${outFolder}/pdf`;
const token = options.token;
const startDate = new Date(options.startDate);
const endDate = new Date(options.endDate);

if (!fs.existsSync(outFolder)) {
    fs.mkdirSync(outFolder);
}

if (!fs.existsSync(outPdfFolder)) {
    fs.mkdirSync(outPdfFolder);
}

const fetchWithAuth = async (url, params, token) => {
    const headers = new Headers();
    headers.append('Authorization', token);

    const searchParams = new URLSearchParams();
    Object
        .keys(params)
        .forEach(k => {
            searchParams.append(k, params[k]);
        });
    const searchParamsString = searchParams.toString();

    const fetchUrl = `${url}?${searchParamsString}`

    const response = await fetch(fetchUrl, {
        method: 'GET',
        headers: headers
    });

    return await response.json();
};


const fetchTicket = (ticketNumber, fileName, token) => {
    const url = 'https://popandpay2-api.xgillab.com/guest/get-order-data';

    const ticketParams = {
        withPicture: 'O',
        ticketNumber,
    };

    fetchWithAuth(url, ticketParams, token)
        .then(({ data }) => {
            const path = `${outPdfFolder}/${fileName}.pdf`;
            const html = data.FICHIER;
            const text = convert(html);

            const doc = new PDFDocument();
            doc.pipe(fs.createWriteStream(path, { overwrite: true }));
            doc.text(text);
            doc.end();
        })
        .catch(error => console.error('fetchTicketErrors: ', error));
}

const fetchOrders = async () => {
    const url = 'https://popandpay2-api.xgillab.com/guests/get-orders';

    const articles = [];
    const articleMap = new Map();

    let inPeriod = true;
    let numPage = 0;

    while (inPeriod) {
        numPage++;
        console.debug('Fetching page: ', numPage);

        const pageParam = {
            numPage: numPage,
            qty: 10
        };

        const response = await fetchWithAuth(url, pageParam, token);
        const { data } = response;
        const { orders } = data;

        inPeriod = orders
            .map(({ date }) => {
                const d = new Date(date);
                return !(endDate < d);
            })
            .reduce((p, c) => p || c, false);

        data
            .orders
            .filter(({ date }) => {
                const d = new Date(date);
                return !(d < startDate) && !(endDate < d);
            })
            .forEach(({ numeroTicket, date, orderDetails }) => {
                const dd = new Date(date);
                const y = dd.getFullYear();
                const m = dd.getMonth();
                const mString = (m + 1).toString().padStart(2, '0');
                const d = dd.getDate();
                const dString = d.toString().padStart(2, '0');
                const hh = dd.getHours();
                const hhString = hh.toString().padStart(2, '0');
                const mm = dd.getMinutes();
                const mmString = mm.toString().padStart(2, '0');

                orderDetails
                    .forEach(({
                        codeArticle,
                        nomArticle,
                        quantity,
                        ttc
                    }) => {
                        articles.push({
                            code: codeArticle,
                            label: nomArticle,
                            count: parseInt(quantity),
                            price: parseFloat(ttc)
                        });

                        if (articleMap.has(codeArticle)) {
                            const article = articleMap.get(codeArticle);

                            articleMap.set(
                                codeArticle,
                                {
                                    ...article,
                                    count: article.count + parseInt(quantity),
                                    price: article.price + parseFloat(ttc)
                                }
                            );
                        } else {
                            articleMap.set(
                                codeArticle,
                                {
                                    code: codeArticle,
                                    label: nomArticle,
                                    count: parseInt(quantity),
                                    price: parseFloat(ttc)
                                }
                            );
                        }
                    });


                const fileName = `${y}${mString}${dString}_${hhString}${mmString}_${numeroTicket}`;
                fetchTicket(numeroTicket, fileName, token);
            });
    }

    console.debug(`Articles found so far: ${articleMap.size}`);
    const articleCsv = articles
        .reduce((previous, {
            code,
            label,
            count,
            price
        }) => {
            return `${previous};${code};${label};${count};${price}\n`;
        }, 'code;label;count;price\n');

    fs.writeFileSync(
        `${outFolder}/articles.csv`,
        articleCsv
    );

    const articleSummaryCsv = Array
        .from(articleMap.values())
        .reduce((previous, {
            code,
            label,
            count,
            price
        }) => {
            return `${previous};${code};${label};${count};${price}\n`;
        }, 'code;label;count;price\n');

    fs.writeFileSync(
        `${outFolder}/articles_summary.csv`,
        articleSummaryCsv
    );
}

fetchOrders();